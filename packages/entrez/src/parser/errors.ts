/** The errors `Bio.Entrez.Parser` raises, worded as Biopython words them. */
import { ValueError } from "@biolibs/core";

/**
 * Mirrors `Bio.Entrez.Parser.NotXMLError`: the data does not look like XML at all.
 *
 * @example
 * ```ts
 * new NotXMLError("XML declaration not found").message;
 * // "Failed to parse the XML data (XML declaration not found). Please make sure that the input data are in XML format."
 * ```
 */
export class NotXMLError extends ValueError {
  /** What the parser objected to. */
  readonly msg: string;

  /** @param message - What the parser objected to. */
  constructor(message: string) {
    super(`Failed to parse the XML data (${message}). Please make sure that the input data are in XML format.`);
    this.name = "NotXMLError";
    this.msg = message;
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.CorruptedXMLError`: the data began as XML and then went wrong.
 *
 * @example
 * ```ts
 * new CorruptedXMLError("Premature end of data").message;
 * // "Failed to parse the XML data (Premature end of data). Please make sure that the input data are not corrupted."
 * ```
 */
export class CorruptedXMLError extends ValueError {
  /** What the parser objected to. */
  readonly msg: string;

  /** @param message - What the parser objected to. */
  constructor(message: string) {
    super(`Failed to parse the XML data (${message}). Please make sure that the input data are not corrupted.`);
    this.name = "CorruptedXMLError";
    this.msg = message;
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.ValidationError`: the XML has a tag its DTD does not define. Only a validating
 * parser raises it; with `validate: false` such tags are skipped.
 *
 * @example
 * ```ts
 * new ValidationError("Foo").message.startsWith("Failed to find tag 'Foo' in the DTD.");   // true
 * ```
 */
export class ValidationError extends ValueError {
  /** The tag that was not found. */
  readonly tagName: string;

  /** @param name - The tag that was not found. */
  constructor(name: string) {
    super(`Failed to find tag '${name}' in the DTD. To skip all tags that are not represented in the DTD, please call Bio.Entrez.read or Bio.Entrez.parse with validate=False.`);
    this.name = "ValidationError";
    this.tagName = name;
  }
}

/**
 * Mirrors `Bio.StreamModeError`: the data was given as text where bytes are needed. An XML document says what
 * its own encoding is, so it has to arrive undecoded.
 *
 * @example
 * ```ts
 * new StreamModeError("the XML file must be opened in binary mode.").name;   // "StreamModeError"
 * ```
 */
export class StreamModeError extends ValueError {
  /** @param message - Which mode was wanted. */
  constructor(message: string) {
    super(message);
    this.name = "StreamModeError";
  }
}
