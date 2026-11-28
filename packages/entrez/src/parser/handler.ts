/**
 * `Bio.Entrez.Parser.DataHandler`: reads one XML document from NCBI's E-utilities into elements.
 *
 * The class is the meeting point of two things kept in other files — what a DTD says each element is
 * (`schema.ts`) and the handlers that build elements as a document goes by (`element-handlers.ts`). What is
 * here is the rest: starting and finishing a parse, finding the DTD or schema a document names, and keeping
 * track of namespaces.
 */
import { RuntimeError, ValueError } from "@biolibs/core";
import { type Element, ParseError, PullParser } from "@biolibs/seqio";
import { openDtdFile, openXsdFile } from "../bundled.js";
import { URLError } from "../errors.js";
import { type Attributes, ExpatError, ExpatParser } from "../expat/index.js";
import { ElementHandlers, item } from "./element-handlers.js";
import type { EntrezElement } from "./elements.js";
import { CorruptedXMLError, NotXMLError } from "./errors.js";
import { pyAssert } from "./schema.js";
import { basename, dirname, urlParts, verifySecurity } from "./security.js";

/** What Biopython says when the parser finished without an error and without a record. */
const BUG = "Failed to parse the XML file correctly, possibly due to a bug in Bio.Entrez. Please contact the Biopython developers via the mailing list or GitHub for assistance.";
/** The reason given when a schema is not among the ones the parser has: it cannot go and fetch it. */
export const NOT_AVAILABLE = "the parser cannot download while it parses; add the file with registerXsd first";
/** How many bytes `parse` hands the parser at a time. */
const BLOCK = 1024;

/**
 * Parse a whole XML document into a tree: `xml.etree.ElementTree.fromstring`.
 *
 * @param bytes - The document.
 * @returns Its root element.
 * @throws ParseError if it is not well-formed.
 */
function fromstring(bytes: Uint8Array): Element {
  const parser = new PullParser(bytes);
  const events = [...parser.feed(bytes.length)];
  for (const e of events) if (e.kind === "error") throw e.error;
  events.push(...parser.close());
  const root = events.find((e) => e.kind === "start");
  if (root === undefined || root.kind !== "start") throw new ParseError("no element found: line 1, column 0", [1, 0]);
  return root.elem;
}

/**
 * Data handler for parsing NCBI XML from Entrez: the class behind {@link read} and {@link parse}.
 *
 * @example
 * ```ts
 * const xml = '<?xml version="1.0"?><!DOCTYPE eSearchResult SYSTEM "esearch.dtd"><eSearchResult><Count>5</Count></eSearchResult>';
 * const record = new DataHandler(true, false, false).read(new TextEncoder().encode(xml));
 * record.repr();   // "{'Count': '5'}"
 * ```
 */
export class DataHandler extends ElementHandlers {
  /** The URLs of the DTDs being loaded, outermost first: a DTD named by a trusted DTD is trusted too. */
  readonly dtdUrls: string[] = [];
  /** Set to accept a DTD or schema from anywhere, over any scheme. */
  bypassUrlSecurity = false;
  /** The namespace URI bound to the `xsi` prefix, once a document has declared it. */
  schemaNamespace: string | null = null;

  /**
   * @param validate - Whether a tag the DTD does not define is an error; when false such tags are skipped.
   * @param escape - Whether `&`, `<` and `>` in text are replaced by their HTML escapes.
   * @param ignoreErrors - Whether an error message in the XML is kept as an `ErrorElement` rather than raised.
   */
  constructor(validate: boolean, escape: boolean, ignoreErrors: boolean) {
    const parser = new ExpatParser();
    super(parser, validate, escape, ignoreErrors);
    parser.XmlDeclHandler = this.xmlDeclHandler;
  }

  /** The error for an XML problem: corrupted if the document got as far as declaring itself XML, not XML otherwise. */
  private wrap(error: ExpatError | string): Error {
    // We saw the initial <?xml declaration, so we can be sure that we are parsing XML data. Most likely, the
    // XML file is corrupted. Otherwise the input data is probably not in XML format.
    const message = typeof error === "string" ? error : error.message;
    return this.parser?.StartElementHandler ? new CorruptedXMLError(message) : new NotXMLError(message);
  }

  /** The record, or the error for there being none. */
  private finished(): EntrezElement | null {
    if (this.hasRecord) return this.record;
    // We saw the initial <?xml declaration, and expat didn't notice any errors, so self.record should be
    // defined. If not, this is a bug. Without the declaration, the input data is probably not in XML format.
    throw this.parser?.StartElementHandler ? new RuntimeError(BUG) : new NotXMLError("XML declaration not found");
  }

  /**
   * Set up the parser and let it read the XML results.
   *
   * @param source - The whole document, undecoded.
   * @returns The record.
   * @throws NotXMLError, CorruptedXMLError, ValidationError, and whatever else the document earns.
   */
  read(source: Uint8Array): EntrezElement {
    try {
      this.live.ParseFile(source);
    } catch (error) {
      if (error instanceof ExpatError) throw this.wrap(error);
      throw error;
    }
    const record = this.finished();
    // A document whose root is a string element leaves `None` here, and Python fails trying to tidy it.
    if (record === null) throw new TypeError("'NoneType' object has no attribute 'key'");
    delete record.key;
    return record;
  }

  /**
   * Set up the parser and let it read the XML results, a record at a time.
   *
   * The document is fed to the parser 1,024 bytes at a time, and a record is handed over once the one after
   * it has begun — so a document that goes wrong late still yields the records before the fault.
   *
   * @param source - The whole document, undecoded.
   * @yields Each record of a document whose root is a list.
   * @throws ValueError if the root is not a list; NotXMLError, CorruptedXMLError and the rest as for `read`.
   */
  *parse(source: Uint8Array): Generator<EntrezElement | EntrezElement[]> {
    const parser = this.live;
    parser.setSource(source);
    let records: (EntrezElement | EntrezElement[])[];
    try {
      for (let at = 0; ; at += BLOCK) {
        // Read in another block of data from the file.
        const size = Math.max(0, Math.min(BLOCK, source.length - at));
        parser.Parse(size, false);
        const record = this.finished();
        if (!Array.isArray(record)) throw new ValueError("The XML file does not represent a list. Please use Entrez.read instead of Entrez.parse.");
        records = record;
        if (size === 0) break;
        // Then the first record is finished, while the second record is still a work in progress.
        while (records.length >= 2) yield records.shift()!;
      }
    } catch (error) {
      if (error instanceof ExpatError) throw this.wrap(error);
      throw error;
    }
    // We have reached the end of the XML file
    this.parser = null;
    // No more XML data, but there is still some unfinished business
    if (this.element !== null) throw new CorruptedXMLError("Premature end of data");
    // Send out the remaining records
    yield* records;
  }

  /** Set XML handlers when an XML declaration is found. */
  xmlDeclHandler = (): void => {
    const parser = this.live;
    parser.CharacterDataHandler = this.characterDataHandler;
    parser.ExternalEntityRefHandler = this.externalEntityRefHandler;
    parser.StartNamespaceDeclHandler = this.startNamespaceDeclHandler;
    parser.EndNamespaceDeclHandler = this.endNamespaceDeclHandler;
    parser.StartElementHandler = this.handleMissingDocumentDefinition;
  };

  /** Raise an Exception if neither a DTD nor an XML Schema is found. */
  handleMissingDocumentDefinition = (): void => {
    throw new ValueError("As the XML data contained neither a Document Type Definition (DTD) nor an XML Schema, Bio.Entrez is unable to parse these data. We recommend using a generic XML parser from the Python standard library instead, for example ElementTree.");
  };

  /** Handle start of an XML namespace declaration. */
  startNamespaceDeclHandler = (prefix: string | null, uri: string | null): void => {
    if (prefix === "xsi") {
      // This is an xml schema
      this.schemaNamespace = uri;
      this.live.StartElementHandler = this.schemaHandler;
      return;
    }
    // Note that the DTD for MathML specifies a default attribute that declares the namespace for each MathML
    // element. This means that MathML element in the XML has an invisible MathML namespace declaration that
    // triggers a call to startNamespaceDeclHandler and endNamespaceDeclHandler. Therefore we need to count how
    // often startNamespaceDeclHandler and endNamespaceDeclHandler were called to find out their first and last
    // invocation for each namespace.
    if (prefix === "mml") pyAssert(uri === "http://www.w3.org/1998/Math/MathML");
    else if (prefix === "xlink") pyAssert(uri === "http://www.w3.org/1999/xlink");
    else if (prefix === "ali") pyAssert(uri !== null && uri.replace(/\/+$/, "") === "http://www.niso.org/schemas/ali/1.0");
    else throw new ValueError(`Unknown prefix '${prefix ?? "None"}' with uri '${uri ?? "None"}'`);
    this.namespaceLevel.set(prefix, (this.namespaceLevel.get(prefix) ?? 0) + 1);
    this.namespacePrefix.set(uri!, prefix);
  };

  /** Handle end of an XML namespace declaration. */
  endNamespaceDeclHandler = (prefix: string | null): void => {
    if (prefix === "xsi") return;
    const name = prefix ?? "None";
    const level = (this.namespaceLevel.get(name) ?? 0) - 1;
    this.namespaceLevel.set(name, level);
    if (level !== 0) return;
    for (const [key, value] of this.namespacePrefix) {
      if (value !== prefix) continue;
      this.namespacePrefix.delete(key);
      return;
    }
    throw new RuntimeError("Failed to find namespace prefix");
  };

  /** Process the XML schema (before processing the element). */
  schemaHandler = (name: string, attrs: Attributes): void => {
    const schema = item(attrs, `${this.schemaNamespace ?? "None"} noNamespaceSchemaLocation`);
    this.verifySecurity(schema);
    const filename = basename(schema);
    const bytes = openXsdFile(filename);
    // if there is no local xsd file Biopython grabs the url; this port cannot, and says so as a failed request
    if (bytes === null) throw new URLError(NOT_AVAILABLE);
    this.parseXsd(fromstring(bytes));
    // continue handling the element
    this.startElementHandler(name, attrs);
    // reset the element handler
    this.live.StartElementHandler = this.startElementHandler;
  };

  /**
   * Check if the given URL is from a trustable source. When {@link DataHandler.bypassUrlSecurity} is set, all
   * URL security checks are skipped.
   *
   * @param url - The URL of a DTD or schema.
   * @param verifyHostname - Whether the host must be NCBI's.
   */
  verifySecurity(url: string, verifyHostname = true): void {
    if (!this.bypassUrlSecurity) verifySecurity(url, verifyHostname);
  }

  /**
   * Handle external entity reference in order to load the DTD locally, instead of downloading it from the URL
   * specified in the XML. If the DTD is not among the ones Biopython ships or the caller has registered, the
   * parse fails as Biopython's does when the download fails.
   */
  externalEntityRefHandler = (context: string | null, _base: string | null, systemId: string | null): number => {
    if (systemId === null) throw new TypeError("expected string or bytes-like object, got 'NoneType'");
    const scheme = urlParts(systemId).scheme;
    let url: string;
    if (scheme === "http" || scheme === "https" || scheme === "ftp") {
      // Then this is an absolute path to the DTD.
      url = systemId;
    } else if (scheme === "") {
      // Then this is a relative path to the DTD. Look at the parent URL to find the full path; assume the
      // default URL for DTDs if the top parent does not contain an absolute path.
      const parent = this.dtdUrls.at(-1);
      const source = parent === undefined ? "https://www.ncbi.nlm.nih.gov/dtd/" : dirname(parent);
      // urls always have a forward slash, don't use os.path.join
      url = source.replace(/\/+$/, "") + "/" + systemId;
    } else {
      throw new ValueError(`Unexpected URL scheme '${scheme}'`);
    }
    // NOTE: This trusts any external references from a trusted parent, even if these external references go to
    //       unknown hosts, e.g. when NCBI starts referencing things on a new host from existing DTD files.
    //       Needs to be checked *prior* to appending to ``self.dtd_urls``.
    this.verifySecurity(url, this.dtdUrls.length === 0);
    // NOTE: Since ``self.dtd_urls`` being non-empty has security consequences with the check above, we use a
    //       ``finally`` wrap here, in order to guarantee that push and pop are matched.
    this.dtdUrls.push(url);
    try {
      // First, try to load the local version of the DTD file
      const filename = basename(systemId);
      const bytes = openDtdFile(filename);
      // DTD is not available as a local file, and there is no going to the internet for it from here.
      if (bytes === null) throw new RuntimeError(`Failed to access ${filename} at ${url}`);
      const parser = this.live.ExternalEntityParserCreate(context);
      parser.ElementDeclHandler = (name, content) => this.elementDecl(name, content);
      parser.ParseFile(bytes);
    } finally {
      this.dtdUrls.pop();
    }
    this.live.StartElementHandler = this.startElementHandler;
    return 1;
  };
}
