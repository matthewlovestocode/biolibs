/**
 * The half of `Bio.Entrez.Parser.DataHandler` that reads a document: the handlers expat calls for each start
 * tag, end tag and run of text, and the elements they build.
 *
 * Biopython does this by swapping handlers. A start tag for a string element installs a different start
 * handler, one that writes nested tags out as text; the end tag puts the usual one back. Everything here keeps
 * that shape — the same handlers, set and reset at the same moments — because which handler happens to be
 * installed when something goes wrong is part of what the parser does.
 */
import { AttributeError, KeyError, RuntimeError, ValueError, pyRepr } from "@biolibs/core";
import type { Attributes, ExpatParser } from "../expat/index.js";
import { type Container, DictionaryElement, type EntrezElement, ErrorElement, IntegerElement, ListElement, NoneElement, OrderedListElement, StringElement } from "./elements.js";
import { ValidationError } from "./errors.js";
import { Schema, pyAssert } from "./schema.js";

/** Python's `d[key]` on attributes: the value, or a `KeyError` naming the key. */
export function item(attributes: Attributes, key: string): string {
  const value = attributes.get(key);
  if (value === undefined) throw new KeyError(pyRepr(key));
  return value;
}

/**
 * A tag as Biopython names it: `prefix:name` for one in a namespace it knows, and as expat gave it otherwise.
 * Expat reports a namespaced name as the namespace, a space, and the local name.
 *
 * @param tag - The name from expat.
 * @param prefixes - The namespaces in scope, by URI.
 * @returns The two halves when the name is in a namespace, or null when it is not.
 */
function splitName(tag: string): [string, string] | null {
  const parts = tag.split(/\s+/).filter((part) => part !== "");
  return parts.length === 2 ? [parts[0]!, parts[1]!] : null;
}

/** `xml.sax.saxutils.escape`: the three characters that cannot stand for themselves in XML. */
const escape = (text: string): string => text.replaceAll("&", "&amp;").replaceAll(">", "&gt;").replaceAll("<", "&lt;");

/** The element handlers of `DataHandler`, and the state they share. */
export abstract class ElementHandlers extends Schema {
  /** The parser being driven; null once `parse` has finished with it. */
  parser: ExpatParser | null;
  /** The container being filled, or null outside the root element. */
  element: Container | null = null;
  /** The finished (or, during `parse`, growing) record. */
  record: EntrezElement | null = null;
  /** Whether anything has been assigned to {@link ElementHandlers.record}; Python tells by the attribute existing. */
  hasRecord = false;
  /** How deep in skipped or raw elements the reading is. */
  level = 0;
  /** The character data of the element being read, in pieces. */
  data: string[] = [];
  /** The attributes of the string or integer element being read. */
  attributes: Attributes | null = null;
  /** The tags allowed inside the string element being read. */
  allowedTags: ReadonlySet<string> | null = null;
  /** Namespace prefixes in scope, by URI. */
  readonly namespacePrefix = new Map<string, string>();
  /** How many declarations of each prefix are in scope. */
  readonly namespaceLevel = new Map<string, number>();
  /** Whether a tag the DTD does not define is an error rather than something to skip. */
  readonly validating: boolean;
  /** Whether an error message in the XML is kept as an {@link ErrorElement} rather than raised. */
  readonly ignoreErrors: boolean;
  /** The character data handler to use where text is wanted: raw, or escaped. */
  readonly characterDataHandler: (content: string) => void;

  /**
   * @param parser - The parser to drive.
   * @param validate - Whether unknown tags are errors.
   * @param escaped - Whether text is escaped for HTML.
   * @param ignoreErrors - Whether error messages in the XML are kept rather than raised.
   */
  constructor(parser: ExpatParser, validate: boolean, escaped: boolean, ignoreErrors: boolean) {
    super();
    this.parser = parser;
    this.validating = validate;
    this.ignoreErrors = ignoreErrors;
    this.characterDataHandler = escaped ? this.characterDataHandlerEscape : this.characterDataHandlerRaw;
  }

  /** Called for the XML declaration, and to begin reading a document that has none. */
  abstract xmlDeclHandler: (version: string | null, encoding: string | null, standalone: number | null) => void;
  /** Called to load a DTD. */
  abstract externalEntityRefHandler: (context: string | null, base: string | null, systemId: string | null, publicId: string | null) => number;

  /** The live parser. Biopython would fail on `None` here too. */
  protected get live(): ExpatParser {
    if (this.parser === null) throw new AttributeError("'NoneType' object has no attribute 'StartElementHandler'");
    return this.parser;
  }

  /** Put a new container where it belongs — in its parent, or as the record — and make it the one being filled. */
  private open(element: Container): void {
    const parser = this.live;
    const parent = this.element;
    element.parent = parent;
    // Set self.record here to let Entrez.parse iterate over it
    if (parent === null) this.setRecord(element);
    else parent.store(element);
    this.element = element;
    parser.EndElementHandler = this.endElementHandler;
    parser.CharacterDataHandler = this.skipCharacterDataHandler;
  }

  /** Assign the record. */
  protected setRecord(value: EntrezElement | null): void {
    this.record = value;
    this.hasRecord = true;
  }

  /** `prefix:name` for a namespaced tag, where the namespace is one in scope. */
  private prefixed(tag: string): string {
    if (this.namespacePrefix.size === 0) return tag;
    const split = splitName(tag);
    if (split === null) return tag;
    const prefix = this.namespacePrefix.get(split[0]);
    if (prefix === undefined) throw new KeyError(pyRepr(split[0]));
    return `${prefix}:${split[1]}`;
  }

  /** Handle start of an XML element. */
  startElementHandler = (rawTag: string, attrs: Attributes): void => {
    const parser = this.live;
    const tag = this.prefixed(rawTag);
    if (this.items.has(tag)) {
      pyAssert(tag === "Item");
      const name = item(attrs, "Name");
      const itemtype = item(attrs, "Type");
      attrs.delete("Type");
      if (itemtype === "Structure") {
        attrs.delete("Name");
        // For consistency with lists below, store the element here
        this.open(new DictionaryElement(name, attrs, null, null));
      } else if (name === "ArticleIds" || name === "History") {
        attrs.delete("Name");
        // allowed tags are unknown
        this.open(new DictionaryElement(tag, attrs, null, new Set(["pubmed", "medline"]), name));
      } else if (itemtype === "List") {
        attrs.delete("Name");
        // allowed tags are unknown
        this.open(new ListElement(tag, attrs, null, name));
      } else if (itemtype === "Integer") {
        parser.EndElementHandler = this.endIntegerElementHandler;
        parser.CharacterDataHandler = this.characterDataHandler;
        this.attributes = attrs;
      } else if (itemtype === "String" || itemtype === "Unknown" || itemtype === "Date" || itemtype === "Enumerator") {
        pyAssert(this.attributes === null);
        this.attributes = attrs;
        parser.StartElementHandler = this.startRawElementHandler;
        parser.EndElementHandler = this.endStringElementHandler;
        parser.CharacterDataHandler = this.characterDataHandler;
      } else {
        throw new ValueError(`Unknown item type ${name}`);
      }
    } else if (this.errors.has(tag)) {
      parser.EndElementHandler = this.endErrorElementHandler;
      parser.CharacterDataHandler = this.characterDataHandler;
    } else if (this.strings.has(tag)) {
      parser.StartElementHandler = this.startRawElementHandler;
      parser.EndElementHandler = this.endStringElementHandler;
      parser.CharacterDataHandler = this.characterDataHandler;
      pyAssert(this.allowedTags === null);
      this.allowedTags = this.strings.get(tag)!;
      pyAssert(this.attributes === null);
      this.attributes = attrs;
    } else if (this.constructors.has(tag)) {
      const how = this.constructors.get(tag)!;
      if (how.kind === "list") this.open(new ListElement(tag, attrs, how.allowedTags));
      else if (how.kind === "dictionary") this.open(new DictionaryElement(tag, attrs, how.allowedTags, how.repeatedTags));
      else this.open(new OrderedListElement(tag, attrs, how.allowedTags, how.firstTag));
    } else {
      // Element not found in DTD
      if (tag === "processing-meta") {
        const terms: string[] = [];
        const dtdVersion = "1.3";
        if (item(attrs, "tagset-family") === "jats") terms.push("JATS");
        if (item(attrs, "base-tagset") === "archiving") terms.push("archivearticle" + dtdVersion.replaceAll(".", "-"));
        if (attrs.get("mathml-version") === "3.0") terms.push("mathml3");
        const url = `https://${item(attrs, "tagset-family")}.nlm.nih.gov/${item(attrs, "base-tagset")}/${dtdVersion}/${terms.join("-")}.dtd`;
        this.xmlDeclHandler(null, null, null);
        this.externalEntityRefHandler(null, null, url, null);
        // remainder will be ignored and will not be stored in the record
      } else if (this.validating) {
        throw new ValidationError(tag);
      }
      // this will not be stored in the record
      parser.StartElementHandler = this.startSkipElementHandler;
      parser.EndElementHandler = this.endSkipElementHandler;
      parser.CharacterDataHandler = this.skipCharacterDataHandler;
      this.level = 1;
    }
  };

  /** Handle start of an XML raw element: a tag inside a string, written back out as text. */
  startRawElementHandler = (rawName: string, rawAttrs: Attributes): void => {
    let name = rawName;
    let attrs = rawAttrs;
    // check if the name is in a namespace
    if (this.namespacePrefix.size > 0) {
      const split = splitName(name);
      if (split !== null) {
        const uri = split[0];
        name = split[1];
        const prefix = this.namespacePrefix.get(uri);
        if (prefix === undefined) throw new KeyError(pyRepr(uri));
        if (this.namespaceLevel.get(prefix) === 1) attrs = new Map([["xmlns", uri]]);
      }
    }
    // self.allowed_tags is ignored for now. Anyway we know what to do with this tag.
    let tag = `<${name}`;
    for (const [key, value] of attrs) tag += ` ${key}="${value}"`;
    tag += ">";
    this.data.push(tag);
    this.live.EndElementHandler = this.endRawElementHandler;
    this.level += 1;
  };

  /** Handle start of an XML skip element. */
  startSkipElementHandler = (): void => {
    this.level += 1;
  };

  /** Put back the handlers for reading inside a container, if there is one. */
  private resume(): void {
    if (this.element === null) return;
    const parser = this.live;
    parser.StartElementHandler = this.startElementHandler;
    parser.EndElementHandler = this.endElementHandler;
    parser.CharacterDataHandler = this.skipCharacterDataHandler;
  }

  /** Handle end of an XML string element. */
  endStringElementHandler = (rawTag: string): void => {
    const element = this.element;
    this.resume();
    const data = this.data.join("");
    this.data = [];
    const attributes = this.attributes;
    this.attributes = null;
    const tag = this.prefixed(rawTag);
    let key = tag;
    if (this.items.has(tag)) {
      pyAssert(tag === "Item");
      if (attributes === null) throw new TypeError("'NoneType' object is not subscriptable");
      key = item(attributes, "Name");
      attributes.delete("Name");
    }
    const value = new StringElement(data, tag, attributes as Attributes, key);
    // At the top level there is nothing to store it in, and Biopython records that nothing.
    if (element === null) this.setRecord(element);
    else element.store(value);
    this.allowedTags = null;
  };

  /** Handle end of an XML raw element. */
  endRawElementHandler = (rawName: string): void => {
    this.level -= 1;
    if (this.level === 0) this.live.EndElementHandler = this.endStringElementHandler;
    let name = rawName;
    if (this.namespacePrefix.size > 0) {
      const split = splitName(name);
      if (split !== null) name = split[1];
    }
    this.data.push(`</${name}>`);
  };

  /** Handle end of an XML skip element. */
  endSkipElementHandler = (): void => {
    this.level -= 1;
    if (this.level === 0) {
      const parser = this.live;
      parser.StartElementHandler = this.startElementHandler;
      parser.EndElementHandler = this.endElementHandler;
    }
  };

  /** Handle end of an XML error element. */
  endErrorElementHandler = (tag: string): void => {
    const element = this.element;
    this.resume();
    const data = this.data.join("");
    if (data === "") return;
    if (!this.ignoreErrors) throw new RuntimeError(data);
    this.data = [];
    const value = new ErrorElement(data, tag);
    if (element === null) this.setRecord(element);
    else element.store(value);
  };

  /** Handle end of an XML element: step back out to its parent. */
  endElementHandler = (): void => {
    const element = this.element;
    if (element === null) throw new AttributeError("'NoneType' object has no attribute 'parent'");
    this.element = element.parent ?? null;
    delete element.parent;
  };

  /** Handle end of an XML integer element. */
  endIntegerElementHandler = (tag: string): void => {
    const attributes = this.attributes;
    this.attributes = null;
    pyAssert(tag === "Item");
    if (attributes === null) throw new TypeError("'NoneType' object is not subscriptable");
    const key = item(attributes, "Name");
    attributes.delete("Name");
    let value: IntegerElement | NoneElement;
    if (this.data.length > 0) {
      const text = this.data.join("");
      value = new IntegerElement(text, tag, attributes, key);
      this.data = [];
    } else {
      value = new NoneElement(tag, attributes, key);
    }
    const element = this.element;
    if (element === null) {
      this.setRecord(value);
    } else {
      const parser = this.live;
      parser.EndElementHandler = this.endElementHandler;
      parser.CharacterDataHandler = this.skipCharacterDataHandler;
      element.store(value);
    }
  };

  /** Handle character data as-is (raw). */
  characterDataHandlerRaw = (content: string): void => {
    this.data.push(content);
  };

  /** Handle character data by encoding it. */
  characterDataHandlerEscape = (content: string): void => {
    this.data.push(escape(content));
  };

  /** Handle character data by skipping it. */
  skipCharacterDataHandler = (): void => {};
}
