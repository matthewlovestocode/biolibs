/**
 * A parser with `pyexpat`'s shape: handlers are set as properties, and it calls whichever is set at the moment
 * an event arrives. Biopython's Entrez parser is written against that — it swaps handlers from inside handlers —
 * so the port needs the same thing to stand on.
 *
 * The scanning is done by the XML scanner of `@biolibs/seqio`, a step at a time, with this module adding what a
 * validating reader needs around it: the document type declaration is parsed, external entities are handed to a
 * handler, and what the DTD declares is fed back to the scanner.
 */
import { XmlPullScanner, type XmlEvent } from "@biolibs/seqio";
import { type ContentModel, Dtd } from "./dtd.js";
import { ExpatError, expatErrorAt } from "./errors.js";
import { isAsciiNameStart, isSpace } from "./chars.js";
import { type DtdHost, Incomplete, PrologProcessor } from "./processor.js";

/** The attributes of a start tag, in the order expat gives them: as written, then the DTD's defaults. */
export type Attributes = Map<string, string>;

/** What the handler for an external entity is given: `(context, base, systemId, publicId)`. It answers 1 for success. */
export type ExternalEntityRefHandler = (context: string | null, base: string | null, systemId: string | null, publicId: string | null) => number;

/** The handlers the two kinds of parser share, and `pyexpat`'s way of dropping them all when one of them throws. */
abstract class Handlers implements DtdHost {
  /** Called with `(version, encoding, standalone)` for the XML declaration; `standalone` is -1 when it is not given. */
  XmlDeclHandler: ((version: string | null, encoding: string | null, standalone: number) => void) | null = null;
  /** Called with `(name, attributes)` for each start tag. */
  StartElementHandler: ((name: string, attributes: Attributes) => void) | null = null;
  /** Called with `(name)` for each end tag. */
  EndElementHandler: ((name: string) => void) | null = null;
  /** Called with `(data)` for character data, possibly in several pieces. */
  CharacterDataHandler: ((data: string) => void) | null = null;
  /** Called with `(prefix, uri)` when a namespace comes into scope, before the start tag that declares it. */
  StartNamespaceDeclHandler: ((prefix: string | null, uri: string | null) => void) | null = null;
  /** Called with `(prefix)` when a namespace goes out of scope, after the end tag. */
  EndNamespaceDeclHandler: ((prefix: string | null) => void) | null = null;
  /** Called with `(context, base, systemId, publicId)` for the external subset and each external parameter entity. */
  ExternalEntityRefHandler: ExternalEntityRefHandler | null = null;
  /** Called with `(name, model)` for each `<!ELEMENT>`. */
  ElementDeclHandler: ((name: string, content: ContentModel) => void) | null = null;
  /** Called with `(element, attribute, type, default, required)` for each attribute of an `<!ATTLIST>`. */
  AttlistDeclHandler: ((element: string, attribute: string, type: string, value: string | null, required: boolean) => void) | null = null;
  /** Called with `(name, isParameterEntity, value, base, systemId, publicId, notationName)` for each `<!ENTITY>`. */
  EntityDeclHandler: ((name: string, isParameter: boolean, value: string | null, base: null, systemId: string | null, publicId: string | null, notation: string | null) => void) | null = null;
  abstract readonly dtd: Dtd;
  abstract readonly isParamEntity: boolean;

  /** Forget every handler. */
  protected clearHandlers(): void {
    this.ExternalEntityRefHandler = this.ElementDeclHandler = this.AttlistDeclHandler = this.EntityDeclHandler = null;
    this.XmlDeclHandler = this.StartElementHandler = this.EndElementHandler = this.CharacterDataHandler = null;
    this.StartNamespaceDeclHandler = this.EndNamespaceDeclHandler = null;
  }

  /** Every handler of another parser, which is what a parser made for an external entity starts with. */
  protected inherit(parent: Handlers): void {
    this.ExternalEntityRefHandler = parent.ExternalEntityRefHandler;
    this.ElementDeclHandler = parent.ElementDeclHandler;
    this.AttlistDeclHandler = parent.AttlistDeclHandler;
    this.EntityDeclHandler = parent.EntityDeclHandler;
    this.XmlDeclHandler = parent.XmlDeclHandler;
    this.StartElementHandler = parent.StartElementHandler;
    this.EndElementHandler = parent.EndElementHandler;
    this.CharacterDataHandler = parent.CharacterDataHandler;
    this.StartNamespaceDeclHandler = parent.StartNamespaceDeclHandler;
    this.EndNamespaceDeclHandler = parent.EndNamespaceDeclHandler;
  }

  /** @param version - The version given. @param encoding - The encoding given. @param standalone - 1, 0, or -1 when not given. */
  xmlDecl(version: string | null, encoding: string | null, standalone: number): void {
    const handler = this.XmlDeclHandler;
    if (handler !== null) this.guard(() => handler(version, encoding, standalone));
  }

  /**
   * Run a handler. If it throws, every handler is dropped before the error goes on its way, which is what
   * `pyexpat` does — and what Biopython, looking afterwards at whether a handler is still set, relies on.
   */
  protected guard<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      this.clearHandlers();
      this.handling = true;
      throw error;
    }
  }

  /** True once a handler has thrown: the error on its way out is the handler's, not the parser's. */
  protected handling = false;

  /** @returns Whether an `ElementDeclHandler` is set. */
  wantsElementDecl(): boolean {
    return this.ElementDeclHandler !== null;
  }

  /** @param name - The element. @param content - Its content model. */
  elementDecl(name: string, content: ContentModel): void {
    const handler = this.ElementDeclHandler;
    if (handler !== null) this.guard(() => handler(name, content));
  }

  /** @param element - The element. @param attribute - The attribute. @param type - Its type. @param value - Its default. @param required - Whether it is required, or fixed. */
  attlistDecl(element: string, attribute: string, type: string, value: string | null, required: boolean): void {
    const handler = this.AttlistDeclHandler;
    if (handler !== null) this.guard(() => handler(element, attribute, type, value, required));
  }

  /** @param name - The entity. @param isParameter - Whether it is a parameter entity. @param value - Its text. @param systemId - Where it lives. @param publicId - Its public identifier. @param notation - Its notation. */
  entityDecl(name: string, isParameter: boolean, value: string | null, systemId: string | null, publicId: string | null, notation: string | null): void {
    const handler = this.EntityDeclHandler;
    if (handler !== null) this.guard(() => handler(name, isParameter, value, null, systemId, publicId, notation));
  }

  /** @returns Whether an `ExternalEntityRefHandler` is set. */
  hasExternalEntityRef(): boolean {
    return this.ExternalEntityRefHandler !== null;
  }

  /**
   * @param systemId - Where the entity lives. @param publicId - Its public identifier.
   * @param context - Null for the external subset and for parameter entities; the name of a general entity.
   * @returns Whether the handler reported success.
   */
  externalEntityRef(systemId: string | null, publicId: string | null, context: string | null = null): boolean {
    const handler = this.ExternalEntityRefHandler;
    return handler === null || Boolean(this.guard(() => handler(context, null, systemId, publicId)));
  }
}

/**
 * Decode an external entity: UTF-8 unless its text declaration names Latin-1 or ASCII.
 *
 * @param source - The entity's bytes, or its text if it is already decoded.
 * @returns The text.
 * @throws {@link ExpatError} for bytes that are not valid in the encoding.
 */
function decodeEntity(source: Uint8Array | string): string {
  if (typeof source === "string") return source;
  const bytes = source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf ? source.subarray(3) : source;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const named = /^<\?xml[^>]*?encoding\s*=\s*["']([A-Za-z][A-Za-z0-9._-]*)["']/.exec(head)?.[1]?.toLowerCase() ?? "utf-8";
  if (named === "iso-8859-1" || named === "latin1" || named === "latin-1" || named === "us-ascii" || named === "ascii") return new TextDecoder("latin1").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const lenient = new TextDecoder("utf-8").decode(bytes);
    throw expatErrorAt("not well-formed (invalid token)", lenient, Math.max(0, lenient.indexOf("\ufffd")));
  }
}

/** How much of what it has already parsed expat keeps in its buffer (`XML_CONTEXT_BYTES`). */
const CONTEXT_BYTES = 1024;
/** Half the size of the first buffer expat allocates (`INIT_BUFFER_SIZE`). */
const INIT_BUFFER_SIZE = 1024;

/** The parser `ExternalEntityParserCreate` returns: it reads one external entity into its parent's DTD. */
export class ExternalEntityParser extends Handlers {
  readonly isParamEntity = true;

  /** @param dtd - The DTD being built. @param parent - The parser whose handlers this one starts with. */
  constructor(readonly dtd: Dtd, parent: Handlers) {
    super();
    this.inherit(parent);
  }

  /**
   * Parse the entity.
   *
   * @param source - Its bytes, or its text.
   * @throws {@link ExpatError} if it is not a well-formed external subset.
   */
  ParseFile(source: Uint8Array | string): void {
    const text = decodeEntity(source);
    this.dtd.paramEntityRead = true;
    new PrologProcessor(this, text, false).run(0);
  }
}

/**
 * A document parser, as `xml.parsers.expat.ParserCreate(namespace_separator=" ")` makes one, with parameter
 * entity parsing always on. A name in a namespace is reported as the namespace, a space, and the local name.
 *
 * @example
 * ```ts
 * const parser = new ExpatParser();
 * const names: string[] = [];
 * parser.StartElementHandler = (name) => names.push(name);
 * parser.ParseFile(new TextEncoder().encode("<a xmlns:x='u'><x:b/></a>"));
 * names;   // ["a", "u b"]
 * ```
 */
export class ExpatParser extends Handlers {
  readonly dtd = new Dtd();
  readonly isParamEntity = false;
  private pull: XmlPullScanner | null = null;
  private pending: XmlEvent | null = null;
  private fed = 0;
  /** The byte the first token not yet read in full starts at. */
  private unparsed = 0;
  /** How many bytes of that token there were the last time nothing at all could be read; 0 if something could. */
  private hadBefore = 0;
  /** Expat's input buffer, as far as its size and fill decide when it parses: capacity, read position, end. */
  private readonly buffer = { capacity: 0, ptr: 0, end: 0, lastRequest: 0 };
  private readonly scopes: [string, string][][] = [];
  /** Set once a final `Parse` has succeeded: expat refuses every call after that. */
  private finished = false;

  /**
   * Say what is to be parsed. Nothing is read until {@link ExpatParser.Parse} makes some of it available.
   *
   * @param bytes - The whole document.
   */
  setSource(bytes: Uint8Array): void {
    this.pull = new XmlPullScanner(bytes, { prolog: true, namespaceSeparator: " " });
    this.pull.setDtd(this.dtd);
    this.pending = null;
    this.fed = this.unparsed = this.hadBefore = 0;
    this.finished = false;
    Object.assign(this.buffer, { capacity: 0, ptr: 0, end: 0, lastRequest: 0 });
  }

  /**
   * Make room in the buffer for more input, as expat's `XML_GetBuffer` does: slide what is unread to the front
   * if that is enough, and otherwise double the buffer until it fits. Nothing is stored — only the arithmetic
   * matters, because how full the buffer is decides whether expat will try a held-back token again.
   */
  private takeIntoBuffer(count: number): void {
    const b = this.buffer;
    b.lastRequest = count;
    if (count > b.capacity - b.end || b.capacity === 0) {
      const keep = Math.min(b.ptr, CONTEXT_BYTES);
      const needed = count + (b.end - b.ptr) + keep;
      if (b.capacity !== 0 && needed <= b.capacity) {
        if (keep < b.ptr) {
          const offset = b.ptr - keep;
          b.end -= offset;
          b.ptr -= offset;
        }
      } else {
        const fresh = b.capacity === 0;
        let size = fresh ? INIT_BUFFER_SIZE : b.capacity;
        do size *= 2; while (size < needed);
        b.capacity = size;
        if (!fresh) {
          b.end = b.end - b.ptr + keep;
          b.ptr = keep;
        }
      }
    }
    b.end += count;
  }

  /**
   * Parse a whole document: `pyexpat`'s `ParseFile`.
   *
   * @param bytes - The document.
   * @throws {@link ExpatError} if it is not well-formed.
   */
  ParseFile(bytes: Uint8Array): void {
    this.setSource(bytes);
    this.Parse(bytes.length, true);
  }

  /**
   * Parse the next stretch of the document given to {@link ExpatParser.setSource}: `pyexpat`'s `Parse(data, isfinal)`,
   * with the data named by its length. Handlers are called for whatever those bytes complete.
   *
   * @param count - How many more bytes are now available.
   * @param isFinal - Whether that is the end of the document, which is when an unfinished one becomes an error.
   * @throws {@link ExpatError} if what has been seen so far is not well-formed.
   */
  Parse(count: number, isFinal = false): void {
    const pull = this.pull;
    if (pull === null) return;
    // A parser that has been told the document is over has nothing more to say to anyone, data or no data.
    if (this.finished) {
      const end = pull.problemAt("parsing finished", pull.text.length);
      throw new ExpatError(end.reason, end.line, end.column);
    }
    // Expat does nothing with no data unless it is told that was the end.
    if (count === 0 && !isFinal) return;
    if (count > 0) this.takeIntoBuffer(count);
    this.fed += count;
    const b = this.buffer;
    const haveNow = b.end - b.ptr;
    if (!isFinal) {
      // Since 2.6 expat declines to look again at a token it could not finish until there is twice as much of
      // it as there was — unless the buffer is nearly full, when waiting would only mean growing it. This is
      // what decides which call a handler runs in.
      const available = b.ptr - Math.min(b.ptr, CONTEXT_BYTES) + (b.capacity - b.end);
      if (haveNow < 2 * this.hadBefore && b.lastRequest <= available) return;
    }
    for (;;) {
      const event = this.pending ?? pull.next();
      if (event === null) break;
      if (!isFinal && event.end > this.fed) { this.pending = event; break; }
      this.pending = null;
      this.dispatch(pull, event);
    }
    const problem = pull.problem;
    const waiting = this.pending;
    if (problem !== null && waiting === null && (isFinal || (!problem.atEnd && problem.at <= this.fed))) throw new ExpatError(problem.reason, problem.line, problem.column);
    // Character data is taken as it comes; any other token waits whole, from where it starts — and so does one
    // there is something wrong with, until enough of it has arrived for that to be seen.
    let from = this.fed;
    if (waiting !== null && "begin" in waiting && waiting.begin !== undefined) from = Math.min(waiting.begin, this.fed);
    else if (waiting === null && problem !== null && problem.begin !== undefined) from = Math.min(problem.begin, this.fed);
    this.hadBefore = from === this.unparsed ? haveNow : 0;
    b.ptr += from - this.unparsed;
    this.unparsed = from;
    if (isFinal) this.finished = true;
  }

  /**
   * Make a parser for an external entity, sharing this one's DTD and starting with its handlers.
   *
   * @param context - What the `ExternalEntityRefHandler` was given; always null, since only parameter entities
   *   and the external subset are handed to it.
   * @returns The parser.
   */
  ExternalEntityParserCreate(context: string | null): ExternalEntityParser {
    void context;
    return new ExternalEntityParser(this.dtd, this);
  }

  /** The character an error's line and column point at. */
  private indexOf(text: string, error: ExpatError): number {
    let index = 0;
    for (let line = 1; line < error.lineno; line++) {
      const next = text.slice(index).search(/\r\n?|\n/);
      index += next + (text.startsWith("\r\n", index + next) ? 2 : 1);
    }
    return index + error.offset;
  }

  /** A name as expat reports it with a space for the namespace separator. */
  private static qualify(name: [string | null, string]): string {
    return name[0] ? `${name[0]} ${name[1]}` : name[1];
  }

  /** Call the handlers for one event. */
  private dispatch(pull: XmlPullScanner, event: XmlEvent): void {
    switch (event.kind) {
      case "xmldecl": {
        this.dtd.standalone = event.standalone === true;
        const handler = this.XmlDeclHandler;
        if (handler !== null) this.guard(() => handler(event.version, event.encoding, event.standalone === null ? -1 : Number(event.standalone)));
        break;
      }
      case "doctype": {
        // `<!DOCTYPE` is only the declaration's keyword if white space follows it.
        const after = pull.text[event.at];
        if (!isSpace(after)) {
          if (after === undefined) pull.stop("unclosed token", event.at - 9, true);
          else if (isAsciiNameStart(after)) pull.stop("syntax error", event.at - 9);
          else pull.stop("not well-formed (invalid token)", event.at);
          break;
        }
        try {
          pull.seek(new PrologProcessor(this, pull.text, true).run(event.at));
        } catch (error) {
          if (error instanceof Incomplete) pull.stop(error.reason, error.index, true);
          else if (error instanceof ExpatError && !this.handling) pull.stop(error.reason, this.indexOf(pull.text, error));
          else throw error;
        }
        break;
      }
      case "entityref": {
        const entity = this.dtd.general.get(event.name);
        if (entity !== undefined) this.externalEntityRef(entity.systemId, entity.publicId, event.name);
        break;
      }
      case "nsdecl":
        for (const [prefix, uri] of event.nsDecls) {
          const handler = this.StartNamespaceDeclHandler;
          if (handler !== null) this.guard(() => handler(prefix === "" ? null : prefix, uri === "" ? null : uri));
        }
        if (event.ended) {
          for (const [prefix] of [...event.nsDecls].reverse()) {
            const ended = this.EndNamespaceDeclHandler;
            if (ended !== null) this.guard(() => ended(prefix === "" ? null : prefix));
          }
        }
        break;
      case "start": {
        const declared = event.nsDecls ?? [];
        this.scopes.push(declared);
        for (const [prefix, uri] of declared) {
          const handler = this.StartNamespaceDeclHandler;
          if (handler !== null) this.guard(() => handler(prefix === "" ? null : prefix, uri === "" ? null : uri));
        }
        const handler = this.StartElementHandler;
        if (handler !== null) {
          const attributes: Attributes = new Map(event.attrs.map(([name, value]) => [ExpatParser.qualify(name), value]));
          this.guard(() => handler(ExpatParser.qualify(event.name), attributes));
        }
        break;
      }
      case "end": {
        const handler = this.EndElementHandler;
        if (handler !== null) this.guard(() => handler(ExpatParser.qualify(event.name)));
        for (const [prefix] of (this.scopes.pop() ?? []).reverse()) {
          const ended = this.EndNamespaceDeclHandler;
          if (ended !== null) this.guard(() => ended(prefix === "" ? null : prefix));
        }
        break;
      }
      case "text": {
        const handler = this.CharacterDataHandler;
        if (handler !== null) this.guard(() => handler(event.data));
        break;
      }
      default: break;
    }
  }
}
