/**
 * What each element of a document should become, worked out from its DTD or XML Schema: the half of
 * `Bio.Entrez.Parser.DataHandler` that reads declarations rather than documents.
 *
 * NCBI's XML does not say whether an element is a list or a dictionary; its DTD does, in the element's content
 * model. `(Id*)` is a list. `(Count, RetMax, IdList)` is a dictionary. `(#PCDATA)` is a string. A model that
 * mixes single and repeated children is a dictionary whose repeated keys hold lists.
 */
import { AssertionError, KeyError, pyRepr } from "@biolibs/core";
import type { Element } from "@biolibs/seqio";
import { type ContentModel, model } from "../expat/index.js";

/** How to build the element for a tag: which container, and what it allows. */
export type Constructor =
  | { kind: "list"; allowedTags: ReadonlySet<string> | null }
  | { kind: "dictionary"; allowedTags: ReadonlySet<string> | null; repeatedTags: ReadonlySet<string> | null }
  | { kind: "orderedList"; allowedTags: ReadonlySet<string>; firstTag: string };

/**
 * Python's `assert`: nothing if the condition holds, an `AssertionError` with no message if it does not.
 *
 * @param condition - What must be true.
 * @throws AssertionError if it is not.
 */
export function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

/** The tags of a model's children, as a set. */
const names = (children: readonly ContentModel[]): Set<string> => new Set(children.map((child) => child[2]!));

/** The model expat reports for eSummary's `Item`: `(#PCDATA | Item)*`. */
const isItemModel = (m: ContentModel): boolean =>
  m[0] === model.XML_CTYPE_MIXED && m[1] === model.XML_CQUANT_REP && m[2] === null && m[3].length === 1
  && m[3][0]![0] === model.XML_CTYPE_NAME && m[3][0]![1] === model.XML_CQUANT_NONE && m[3][0]![2] === "Item" && m[3][0]![3].length === 0;

/** What the declarations read so far say about each tag. */
export class Schema {
  /** How to build each container element, by tag. */
  readonly constructors = new Map<string, Constructor>();
  /** The tags that are strings, each with the tags allowed inside it. */
  readonly strings = new Map<string, ReadonlySet<string>>();
  /** The tags whose type is given by a `Type` attribute: eSummary's `Item`. */
  readonly items = new Set<string>();
  /** The tags that carry an error message. */
  readonly errors = new Set<string>();

  /**
   * Take in one `<!ELEMENT>`: decide whether the element is a string, a list, a dictionary or an error.
   * This is `DataHandler.elementDecl`, the callback Biopython gives expat.
   *
   * @param name - The element's name.
   * @param content - Its content model, as expat reports it.
   */
  elementDecl(name: string, content: ContentModel): void {
    if (name.toUpperCase() === "ERROR") {
      this.errors.add(name);
      return;
    }
    if (name === "Item" && isItemModel(content)) {
      // Special case. As far as I can tell, this only occurs in the eSummary DTD.
      this.items.add(name);
      return;
    }
    let m = content;
    // First, remove ignorable parentheses around declarations
    while ((m[0] === model.XML_CTYPE_SEQ || m[0] === model.XML_CTYPE_CHOICE) && (m[1] === model.XML_CQUANT_NONE || m[1] === model.XML_CQUANT_OPT) && m[3].length === 1) {
      m = m[3][0]!;
    }
    // PCDATA declarations correspond to strings
    if (m[0] === model.XML_CTYPE_MIXED || m[0] === model.XML_CTYPE_EMPTY) {
      this.strings.set(name, m[1] === model.XML_CQUANT_REP ? names(m[3]) : new Set());
      return;
    }
    // Children can be anything; use a dictionary-type element
    if (m[0] === model.XML_CTYPE_ANY && m[1] === model.XML_CQUANT_NONE && m[2] === null && m[3].length === 0) {
      this.constructors.set(name, { kind: "dictionary", allowedTags: null, repeatedTags: null });
      return;
    }
    // List-type elements
    if ((m[0] === model.XML_CTYPE_CHOICE || m[0] === model.XML_CTYPE_SEQ) && (m[1] === model.XML_CQUANT_PLUS || m[1] === model.XML_CQUANT_REP)) {
      const children = m[3];
      const allowedTags = names(children);
      if (m[0] === model.XML_CTYPE_SEQ) {
        if (children.length > 1) {
          pyAssert(m[1] === model.XML_CQUANT_PLUS);
          const first = children[0]!;
          pyAssert(first[1] === model.XML_CQUANT_NONE);
          this.constructors.set(name, { kind: "orderedList", allowedTags, firstTag: first[2]! });
          return;
        }
        pyAssert(children.length === 1);
      }
      this.constructors.set(name, { kind: "list", allowedTags });
      return;
    }
    // This is the tricky case. Check which keys can occur multiple times. If only one key is possible, and it
    // can occur multiple times, then this is a list. If more than one key is possible, but none of them can
    // occur multiple times, then this is a dictionary. Otherwise, this is a structure.
    const single: string[] = [];
    const multiple: string[] = [];
    const errors: string[] = [];
    const count = (part: ContentModel): void => {
      const [, quantifier, key, children] = part;
      const repeats = quantifier === model.XML_CQUANT_PLUS || quantifier === model.XML_CQUANT_REP;
      if (key === null) {
        if (repeats) for (const child of children) multiple.push(child[2]!);
        else for (const child of children) count(child);
      } else if (key.toUpperCase() === "ERROR") errors.push(key);
      else if (repeats) multiple.push(key);
      else single.push(key);
    };
    count(m);
    if (single.length === 0 && multiple.length === 1) {
      this.constructors.set(name, { kind: "list", allowedTags: new Set([...multiple, ...errors]) });
    } else {
      this.constructors.set(name, { kind: "dictionary", allowedTags: new Set([...single, ...multiple, ...errors]), repeatedTags: new Set(multiple) });
    }
  }

  /**
   * Take in an XML Schema: `DataHandler.parse_xsd`. Only the shape NCBI's own schemas have is understood — a
   * flat list of elements, each a complex type made of a sequence, attributes, or simple content.
   *
   * @param root - The schema's root element.
   * @throws AssertionError if the schema has some other shape.
   * @throws KeyError if an element has no name, or a sequence member no `ref`.
   */
  parseXsd(root: Element): void {
    const prefix = "{http://www.w3.org/2001/XMLSchema}";
    const attribute = (element: Element, name: string): string => {
      const value = element.attrib.get(name);
      if (value === undefined) throw new KeyError(pyRepr(name));
      return value;
    };
    for (const element of root.children) {
      let isSimpleContent = false;
      const keys: string[] = [];
      const multiple: string[] = [];
      pyAssert(element.tag === prefix + "element");
      const name = attribute(element, "name");
      pyAssert(element.children.length === 1);
      const complexType = element.children[0]!;
      pyAssert(complexType.tag === prefix + "complexType");
      for (const component of complexType.children) {
        const tag = component.tag;
        if (tag === prefix + "attribute") {
          // we could distinguish by type; keeping string for now
          attribute(component, "name");
        } else if (tag === prefix + "sequence") {
          const maxOccurs = component.attrib.get("maxOccurs") ?? "1";
          for (const key of component.children) {
            pyAssert(key.tag === prefix + "element");
            const ref = attribute(key, "ref");
            keys.push(ref);
            if (maxOccurs !== "1" || (key.attrib.get("maxOccurs") ?? "1") !== "1") multiple.push(ref);
          }
        } else if (tag === prefix + "simpleContent") {
          pyAssert(component.children.length === 1);
          const extension = component.children[0]!;
          pyAssert(extension.tag === prefix + "extension");
          pyAssert(attribute(extension, "base") === "xs:string");
          for (const attr of extension.children) {
            pyAssert(attr.tag === prefix + "attribute");
            // we could distinguish by type; keeping string for now
            attribute(attr, "name");
          }
          isSimpleContent = true;
        }
      }
      const allowedTags = new Set(keys);
      if (keys.length === 1 && multiple.length === 1 && multiple[0] === keys[0]) {
        pyAssert(!isSimpleContent);
        this.constructors.set(name, { kind: "list", allowedTags });
      } else if (keys.length >= 1) {
        pyAssert(!isSimpleContent);
        this.constructors.set(name, { kind: "dictionary", allowedTags, repeatedTags: new Set(multiple) });
      } else {
        this.strings.set(name, allowedTags);
      }
    }
  }
}
