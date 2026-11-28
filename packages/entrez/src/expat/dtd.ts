/** What a DTD declares, as expat keeps it: entities, attribute lists, and the flags that decide how strict to be. */
import type { XmlAttDefault, XmlDtd } from "@biolibs/seqio";

/**
 * An element's content model, in the shape `pyexpat` hands to an `ElementDeclHandler`:
 * `[type, quantifier, name, children]`, with the numbers of {@link model}.
 */
export type ContentModel = readonly [type: number, quant: number, name: string | null, children: readonly ContentModel[]];

/**
 * The numbers in a {@link ContentModel}: Python's `xml.parsers.expat.model`.
 *
 * @example
 * ```ts
 * model.XML_CTYPE_MIXED;   // 3
 * ```
 */
export const model = {
  XML_CTYPE_EMPTY: 1, XML_CTYPE_ANY: 2, XML_CTYPE_MIXED: 3, XML_CTYPE_NAME: 4, XML_CTYPE_CHOICE: 5, XML_CTYPE_SEQ: 6,
  XML_CQUANT_NONE: 0, XML_CQUANT_OPT: 1, XML_CQUANT_REP: 2, XML_CQUANT_PLUS: 3,
} as const;

/** One declared entity, general or parameter. */
export interface Entity {
  /** Its name, without the `&` or `%`. */
  name: string;
  /** The replacement text of an internal entity; null for an external one. */
  text: string | null;
  /** Where an external entity lives. */
  systemId: string | null;
  /** The public identifier given with it, white space collapsed. */
  publicId: string | null;
  /** The notation of an unparsed entity. */
  notation: string | null;
  /** True while the entity is being read, which is how a reference to itself is caught. */
  open: boolean;
  /** Whether it was declared in the document's own internal subset, outside any parameter entity. */
  internal: boolean;
}

/**
 * Everything the DTD of one document has declared so far. A document's parser and the parsers it creates for
 * external entities share one of these, as expat's share a `DTD`.
 */
export class Dtd implements XmlDtd {
  /** General entities as the document scanner wants them: replacement text, or null for an external one. */
  readonly entities = new Map<string, string | null>();
  /** Declared attributes by element name, in declaration order. */
  readonly attlists = new Map<string, XmlAttDefault[]>();
  /** General entities in full. */
  readonly general = new Map<string, Entity>();
  /** Parameter entities. */
  readonly params = new Map<string, Entity>();
  /** Whether there is an external subset or a parameter entity reference, which makes unknown entities forgivable. */
  hasParamEntityRefs = false;
  /** Whether the document declared itself standalone. */
  standalone = false;
  /** False once a parameter entity could not be read: declarations after it can no longer be trusted. */
  keepProcessing = true;
  /** Set by a parser created for an external entity when it is given something to parse. */
  paramEntityRead = false;
}

/** A model under construction: expat's "scaffold". */
export interface Scaffold { type: number; quant: number; name: string | null; children: Scaffold[] }

/**
 * Freeze a scaffold into the tuple a handler receives.
 *
 * @param part - The root of the model.
 * @returns The model.
 */
export function buildModel(part: Scaffold): ContentModel {
  return [part.type, part.quant, part.name, part.children.map(buildModel)];
}
