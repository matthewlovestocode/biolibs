/**
 * A small non-validating XML scanner that produces the events Python's expat-based SAX reader would
 * report (with namespace processing on), each tagged with the byte offset at which it completes.
 * Anything that is not well-formed ends the scan with a {@link XmlProblem}.
 */

import { NamespaceScope } from "./xml-names.js";
import { nextPrologToken } from "./prolog-token.js";
import { ENTITIES, decodeDocument, isNameChar, isNameStart, isSpace, isXmlChar } from "./xml-chars.js";
import type { ScanOptions, XmlDtd, XmlEvent, XmlName, XmlProblem, XmlScan } from "./xml-types.js";

/**
 * Where expat blames a declaration that has no usable `version`.
 *
 * It points at the first pseudo-attribute it managed to read — column 6 of `<?xml encoding="UTF-8"?>`, just past
 * `<?xml ` — and just past `<?xml` itself (column 5) when the declaration is empty.
 *
 * @param decl - The declaration, `<?xml` to `?>` inclusive.
 * @returns The character index to report, relative to the declaration's start.
 */
function declarationFault(decl: string): number {
  const m = /^<\?xml(\s+)\S/.exec(decl);
  return m === null ? 5 : 5 + m[1]!.length;
}
/** Thrown inside the scanner to abandon the scan at the first problem; `xml-pull.ts` catches it too. */
export class Stop extends Error {
  constructor(readonly problem: XmlProblem) { super(problem.message); }
}

/** The document a scanner left to read an entity's replacement text, and where the reference to it was. */
interface Outer { s: string; off: Uint32Array; i: number; at: number }

/**
 * The scanner itself: one pass over a decoded document, appending to `events` as it goes. {@link scanXml} runs
 * it to the end; `XmlPullScanner` in `xml-pull.ts` runs it a step at a time.
 */
export class Scanner {
  i = 0;
  readonly events: XmlEvent[] = [];
  private readonly scope = new NamespaceScope();
  private readonly open: string[] = [];
  /** Where the construct being read began: Expat reports an unclosed token there. */
  private tokenStart = 0;
  /** What the document type declared, once whoever reads it has said; null until then, and for a plain scan. */
  dtd: XmlDtd | null = null;
  /** Set when the reader of a `doctype` event has parsed the declaration itself and moved the scanner past it. */
  resumed = false;
  /** Character data read so far and not yet reported, kept here so that an entity with markup in it can flush it. */
  private acc = "";
  /** The documents being read around the current one, outermost first; non-empty inside an entity's text. */
  private readonly outer: Outer[] = [];
  /** Entities whose replacement text is being read, to catch one that refers to itself. */
  private readonly openEntities = new Set<string>();
  /** How many elements were open when the entity being read began: it may not close any of them. */
  private floor = -1;
  /**
   * Where the token being checked ends, when a problem with it can only be noticed once all of it has been read.
   * Expat blames a mismatched end tag at its name, but it has to have seen the whole tag to know.
   */
  private noticedAt: number | null = null;

  constructor(public s: string, private off: Uint32Array, private readonly namespaces = true, private readonly prolog = false, private readonly nsSeparator?: string) {}

  /** Raise a well-formedness problem at character index `at`. */
  fail(message: string, at = this.i, atEnd = false): never {
    let begin: number | undefined = this.off[Math.min(this.tokenStart, this.s.length)];
    // Inside an entity's replacement text expat has only one position to give: the reference in the document.
    if (this.outer.length > 0) {
      begin = undefined;
      const top = this.outer[0]!;
      this.s = top.s;
      this.off = top.off;
      at = top.at;
      atEnd = false;
      this.outer.length = 0;
    }
    // Running out of input mid-token is not an error until the parser is closed.
    if (at >= this.s.length) atEnd = true;
    // Expat normalises the line ends before it counts them, so a lone `\r` and a `\r\n` pair each end a line.
    const before = this.s.slice(0, Math.min(at, this.s.length)).replace(/\r\n?/g, "\n");
    const line = before.split("\n").length;
    const column = before.length - (before.lastIndexOf("\n") + 1);
    const size = this.off[this.s.length]!;
    const noticed = this.noticedAt !== null && this.outer.length === 0 ? Math.max(at + 1, this.noticedAt) : at + 1;
    throw new Stop({
      message: `<unknown>:${line}:${column}: ${message}`, reason: message, line, column,
      at: atEnd ? size : this.off[Math.min(noticed, this.s.length)]!, atEnd, begin,
    });
  }

  /** Raise the problem for input that ends inside a construct. */
  private eof(message = "unclosed token"): never {
    // A carriage return at the very end is not consumed: expat holds it back in case a newline follows, so the
    // position it reports is the one before it.
    const end = this.s.endsWith("\r") ? this.s.length - 1 : this.s.length;
    return this.fail(message, message === "unclosed token" ? this.tokenStart : end, true);
  }

  private at(): string { return this.s[this.i] ?? ""; }
  private skipSpace(): void { while (this.i < this.s.length && isSpace(this.s[this.i]!)) this.i++; }
  private startsWith(t: string): boolean { return this.s.startsWith(t, this.i); }

  /** Read an XML name. */
  private name(): string {
    // Input that stops where a name should start has not gone wrong yet: the token is merely unclosed.
    if (this.i >= this.s.length) return this.eof();
    if (!isNameStart(this.at())) return this.fail("not well-formed (invalid token)");
    const from = this.i;
    while (this.i < this.s.length && isNameChar(this.s[this.i]!)) this.i++;
    return this.s.slice(from, this.i);
  }

  /** Skip to just after `terminator`; end of input is an unclosed token. */
  private skipPast(terminator: string, unclosed = "unclosed token"): string {
    const end = this.s.indexOf(terminator, this.i);
    if (end < 0) return this.eof(unclosed);
    const body = this.s.slice(this.i, end);
    this.i = end + terminator.length;
    return body;
  }

  /**
   * Check the pseudo-attributes of an XML declaration: `version`, then optionally `encoding`, then optionally
   * `standalone`. A port of expat's `doParseXmlDecl`, so that what it objects to, and where, is what expat does.
   *
   * @param decl - The declaration from `<?xml` up to, but not including, its `?>`.
   */
  private checkDeclaration(decl: string): void {
    const end = decl.length;
    let ptr = 5;
    const bad = (at: number): never => this.fail("XML declaration not well-formed", at);
    /** One `name="value"` pair, or null when there are no more. A value may hold only letters, digits, `.`, `-` and `_`. */
    const pseudo = (): { name: string; nameAt: number; value: string; valueAt: number } | null => {
      if (ptr === end) return null;
      if (!isSpace(decl[ptr]!)) bad(ptr);
      while (ptr < end && isSpace(decl[ptr]!)) ptr++;
      if (ptr === end) return null;
      const nameAt = ptr;
      let nameEnd = ptr;
      for (;;) {
        if (ptr >= end || decl[ptr]! > "\u007f") bad(ptr);
        if (decl[ptr] === "=") { nameEnd = ptr; break; }
        if (isSpace(decl[ptr]!)) {
          nameEnd = ptr;
          while (ptr < end && isSpace(decl[ptr]!)) ptr++;
          if (decl[ptr] !== "=") bad(ptr);
          break;
        }
        ptr++;
      }
      if (nameEnd === nameAt) bad(ptr);
      ptr++;
      while (ptr < end && isSpace(decl[ptr]!)) ptr++;
      const open = decl[ptr];
      if (open !== '"' && open !== "'") bad(ptr);
      const valueAt = ++ptr;
      for (; decl[ptr] !== open; ptr++) if (ptr >= end || !/[A-Za-z0-9._-]/.test(decl[ptr]!)) bad(ptr);
      ptr++;
      return { name: decl.slice(nameAt, nameEnd), nameAt, value: decl.slice(valueAt, ptr - 1), valueAt };
    };
    let item = pseudo();
    if (item === null) return bad(ptr);
    if (item.name !== "version") return bad(item.nameAt);
    item = pseudo();
    if (item === null) return;
    if (item.name === "encoding") {
      if (!/^[A-Za-z]/.test(item.value)) return bad(item.valueAt);
      item = pseudo();
      if (item === null) return;
    }
    if (item.name !== "standalone") return bad(item.nameAt);
    if (item.value !== "yes" && item.value !== "no") return bad(item.valueAt);
    while (ptr < end && isSpace(decl[ptr]!)) ptr++;
    if (ptr !== end) bad(ptr);
  }

  /** Decode a reference starting at `&`; returns the text it stands for. */
  private reference(entityAt?: number, inAttribute = false): string {
    const saved = this.tokenStart;
    const amp = this.i;
    this.tokenStart = amp;
    // Expat scans the reference itself and points at the first character that cannot be part of it, which is
    // not the `&` and not some distant semicolon either.
    let j = amp + 1;
    const bad = (): never => this.fail("not well-formed (invalid token)", j);
    if (this.s[j] === "#") {
      j++;
      const digits = this.s[j] === "x" ? (j++, /[0-9a-fA-F]/) : /[0-9]/;
      const from = j;
      while (j < this.s.length && digits.test(this.s[j]!)) j++;
      if (j >= this.s.length) return this.eof();
      if (j === from) bad();
    } else {
      const from = j;
      if (j < this.s.length && isNameStart(this.s[j]!)) {
        j++;
        while (j < this.s.length && isNameChar(this.s[j]!)) j++;
      }
      if (j >= this.s.length) return this.eof();
      if (j === from) bad();
    }
    if (j >= this.s.length) return this.eof();
    if (this.s[j] !== ";") bad();
    const body = this.s.slice(amp + 1, j);
    let out: string | undefined;
    if (body.startsWith("#x")) out = String.fromCodePoint(Math.min(0x110000, parseInt(body.slice(2), 16)) % 0x110000);
    else if (body.startsWith("#")) out = String.fromCodePoint(Math.min(0x10ffff, parseInt(body.slice(1), 10)));
    else if (Object.hasOwn(ENTITIES, body)) out = ENTITIES[body]!;
    else if (this.dtd !== null) {
      const text = this.dtd.entities.get(body);
      // With an external subset or a parameter entity in play expat cannot tell an undeclared entity from one it
      // was never shown, so it lets the reference go and reports nothing for it.
      if (text === undefined && !(this.dtd.hasParamEntityRefs && !this.dtd.standalone)) {
        if (!inAttribute) this.noticedAt = j + 1;
        return this.fail("undefined entity", entityAt ?? this.tokenStart);
      }
      this.i = j + 1;
      this.tokenStart = saved;
      if (text === null && !inAttribute && this.prolog) {
        // An external entity is somebody else's to fetch: say where the reference was and carry on past it.
        this.flushText();
        this.events.push({ kind: "entityref", name: body, end: this.off[this.i]! });
      }
      if (text === undefined || text === null) return "";
      return inAttribute ? this.entityInAttribute(body, text, entityAt ?? amp) : this.entityInContent(body, text, amp);
    }
    if (out === undefined) {
      if (!inAttribute) this.noticedAt = j + 1;
      return this.fail("undefined entity", entityAt ?? this.tokenStart);
    }
    if (!isXmlChar(out.codePointAt(0)!)) return this.fail("reference to invalid character number");
    this.i = j + 1;
    this.tokenStart = saved;
    return out;
  }

  /**
   * An entity's replacement text as it reads inside an attribute value: references in it are followed, white space
   * becomes a space, and markup is refused.
   *
   * @param name - The entity. @param text - Its replacement text. @param at - Where to blame: the start tag.
   * @returns The text to put in the value.
   */
  private entityInAttribute(name: string, text: string, at: number): string {
    if (this.openEntities.has(name)) return this.fail("recursive entity reference", at);
    this.openEntities.add(name);
    const saved = { s: this.s, off: this.off, i: this.i, at };
    this.outer.push(saved);
    this.s = text;
    this.off = new Uint32Array(text.length + 1);
    this.i = 0;
    let out = "";
    while (this.i < this.s.length) {
      const c = this.s[this.i]!;
      if (c === "<") return this.fail("not well-formed (invalid token)");
      if (c === "&") {
        if (this.s.indexOf(";", this.i) === -1) return this.fail("not well-formed (invalid token)");
        out += this.reference(at, true);
        continue;
      }
      out += isSpace(c) ? " " : c;
      this.i++;
    }
    this.outer.pop();
    this.s = saved.s;
    this.off = saved.off;
    this.i = saved.i;
    this.openEntities.delete(name);
    return out;
  }

  /**
   * An entity's replacement text as it reads in content. Text with nothing to parse in it is simply returned;
   * anything else is scanned in place of the reference, so the elements in it are reported like any others.
   *
   * @param name - The entity. @param text - Its replacement text. @param at - Where the reference began.
   * @returns The character data to add where the reference stood, which is empty when the text was scanned.
   */
  private entityInContent(name: string, text: string, at: number): string {
    if (this.openEntities.has(name)) return this.fail("recursive entity reference", at);
    if (!text.includes("<") && !text.includes("&")) return text;
    this.openEntities.add(name);
    const end = this.off[this.i]!;
    const depth = this.open.length;
    const floor = this.floor;
    const saved = { s: this.s, off: this.off, i: this.i, at };
    // What came before the reference is reported first, and everything the entity holds completes where it ends.
    this.flushText();
    this.outer.push(saved);
    this.s = text;
    this.off = new Uint32Array(text.length + 1).fill(end);
    this.i = 0;
    this.floor = depth;
    while (this.contentStep()) { /* one construct at a time, until the text runs out */ }
    if (this.open.length !== depth) return this.fail("asynchronous entity");
    this.floor = floor;
    this.outer.pop();
    this.s = saved.s;
    this.off = saved.off;
    this.i = saved.i;
    this.openEntities.delete(name);
    return "";
  }

  /** Read a quoted attribute value, normalising whitespace and expanding references. */
  private attributeValue(): string {
    // A reference here is expanded once the tag is read, so expat reports an unknown entity at the tag itself.
    const tag = this.tokenStart;
    const quote = this.at();
    if (quote === "") return this.eof();
    if (quote !== '"' && quote !== "'") return this.fail("not well-formed (invalid token)");
    this.i++;
    let out = "";
    for (;;) {
      if (this.i >= this.s.length) return this.eof();
      const c = this.s[this.i]!;
      if (c === quote) { this.i++; return out; }
      if (c === "<") return this.fail("not well-formed (invalid token)");
      if (c === "&") { out += this.reference(tag, true); continue; }
      if (c === "\r" && this.s[this.i + 1] === "\n") this.i++;
      out += isSpace(c) ? " " : c;
      if (!isXmlChar(c.codePointAt(0)!)) return this.fail("not well-formed (invalid token)");
      this.i++;
    }
  }

  /** Parse a start tag (positioned after `<`) and emit its events. */
  private startTag(): void {
    const qname = this.name();
    const raw: [string, string][] = [];
    let duplicateAt: number | null = null;
    for (;;) {
      const hadSpace = isSpace(this.at());
      this.skipSpace();
      if (this.i >= this.s.length) return this.eof();
      const c = this.at();
      if (c === ">" || c === "/") break;
      if (!hadSpace) return this.fail("not well-formed (invalid token)");
      const nameAt = this.i;                 // expat reports a duplicate at the attribute's name, not its value
      const an = this.name();
      this.skipSpace();
      if (this.at() !== "=") return this.at() === "" ? this.eof() : this.fail("not well-formed (invalid token)");
      this.i++;
      this.skipSpace();
      // A repeated name is found when the attributes are gone through, which is after the whole tag has been read.
      if (duplicateAt === null && raw.some(([n]) => n === an)) duplicateAt = nameAt;
      raw.push([an, this.attributeValue()]);
    }
    const empty = this.at() === "/";
    if (empty) { this.i++; if (this.at() === "") return this.eof(); }
    if (this.at() !== ">") return this.fail("not well-formed (invalid token)");
    this.i++;
    // From here on the tag has been read, and anything wrong with it is noticed only now.
    this.noticedAt = this.i;
    if (duplicateAt !== null) return this.fail("duplicate attribute", duplicateAt);

    // What the DTD declared for this element: a type other than CDATA has its value tidied, and an attribute the
    // tag leaves out takes its default, after the ones that were written and in the order they were declared.
    const declared = this.dtd?.attlists.get(qname);
    if (declared !== undefined) {
      for (const pair of raw) {
        const def = declared.find((d) => d.name === pair[0]);
        if (def !== undefined && !def.cdata) pair[1] = pair[1].replace(/ +/g, " ").replace(/^ | $/g, "");
      }
      for (const def of declared) if (def.value !== null && !raw.some(([n]) => n === def.name)) raw.push([def.name, def.value]);
    }
    const bindings = new Map<string, string>();
    const plain: [string, string][] = [];
    for (const [n, v] of raw) {
      if (n === "xmlns") bindings.set("", v);
      else if (n.startsWith("xmlns:")) bindings.set(n.slice(6), v);
      else plain.push([n, v]);
    }
    if (!this.namespaces) {
      // Without namespace processing names are kept as written and `xmlns` attributes are ordinary attributes.
      const end = this.off[this.i]!;
      const name: XmlName = [null, qname];
      this.events.push({ kind: "start", name, attrs: raw.map(([n, v]) => [[null, n] as XmlName, v]), end });
      if (empty) this.events.push({ kind: "end", name, end });
      else { this.open.push(qname); this.names.push(name); }
      return;
    }
    if (this.nsSeparator !== undefined) this.checkBindings(bindings, empty);
    this.scope.push(bindings);
    const name = this.scope.expand(qname, false);
    // Expat blames the whole start tag for an unbound prefix, wherever in it the prefix was used — and by then it
    // has already announced the namespaces the tag did declare.
    const unbound = (): never => {
      if (this.prolog && bindings.size > 0) this.events.push({ kind: "nsdecl", nsDecls: [...bindings], ended: empty, end: this.off[this.i]! });
      return this.fail("unbound prefix", this.tokenStart);
    };
    const attrs: [XmlName, string][] = [];
    for (const [n, v] of plain) {
      const expanded = this.scope.expand(n, true);
      if (expanded === null) return unbound();
      if (attrs.some(([e]) => e[0] === expanded[0] && e[1] === expanded[1])) return this.fail("duplicate attribute", this.i - 1);
      attrs.push([expanded, v]);
    }
    if (name === null) return unbound();
    this.noticedAt = null;
    const end = this.off[this.i]!;
    const begin = this.off[this.tokenStart]!;
    // Declarations in written order (what ElementTree's "start-ns" events report), default namespace as prefix "".
    this.events.push({ kind: "start", name, attrs, end, nsDecls: [...bindings], begin });
    if (empty) {
      this.events.push({ kind: "end", name, end, begin });
      this.scope.pop();
    } else {
      this.open.push(qname);
      this.names.push(name);
    }
  }

  private readonly names: XmlName[] = [];

  /**
   * Refuse the namespace declarations expat refuses: a port of its `addBinding`. The reserved prefixes may not
   * be rebound, a prefix may not be undeclared, and — because a reader built on expat splits the names it is
   * handed at the separator — a namespace may not contain the separator.
   *
   * @param bindings - What a start tag declares, by prefix, in order.
   * @param empty - Whether the tag is an empty-element tag, whose declarations expat takes back when it fails.
   */
  private checkBindings(bindings: Map<string, string>, empty: boolean): void {
    const done: [string, string][] = [];
    const refuse = (reason: string): never => {
      // The declarations before the bad one have already been announced.
      if (done.length > 0) this.events.push({ kind: "nsdecl", nsDecls: done, ended: empty, end: this.off[this.i]! });
      return this.fail(reason, this.tokenStart);
    };
    for (const [prefix, uri] of bindings) {
      if (uri === "" && prefix !== "") refuse("must not undeclare prefix");
      if (prefix === "xmlns") refuse("reserved prefix (xmlns) must not be declared or undeclared");
      const mustBeXml = prefix === "xml";
      if (uri.includes(this.nsSeparator!)) refuse("syntax error");
      const isXml = uri === "http://www.w3.org/XML/1998/namespace";
      if (mustBeXml !== isXml) refuse(mustBeXml ? "reserved prefix (xml) must not be undeclared or bound to another namespace name" : "prefix must not be bound to one of the reserved namespace names");
      if (!mustBeXml && uri === "http://www.w3.org/2000/xmlns/") refuse("prefix must not be bound to one of the reserved namespace names");
      done.push([prefix, uri]);
    }
  }

  /** Parse an end tag (positioned after `</`). */
  private endTag(): void {
    const nameStart = this.i;
    const qname = this.name();
    this.skipSpace();
    if (this.i >= this.s.length) return this.eof();
    if (this.at() !== ">") return this.fail("not well-formed (invalid token)");
    this.i++;
    this.noticedAt = this.i;
    // An end tag inside an entity's text may only close what that text opened.
    if (this.open.length <= this.floor) return this.fail("asynchronous entity");
    if (this.open.pop() !== qname) return this.fail("mismatched tag", nameStart);
    this.noticedAt = null;
    this.events.push({ kind: "end", name: this.names.pop()!, end: this.off[this.i]!, begin: this.off[this.tokenStart]! });
    if (this.namespaces) this.scope.pop();
  }

  /** Skip a comment (positioned after `<!--`). */
  private comment(): void {
    const body = this.skipPast("-->");
    if (body.includes("--") || body.endsWith("-")) this.fail("not well-formed (invalid token)");
    this.events.push({ kind: "comment", data: body, end: this.off[this.i]!, begin: this.off[this.tokenStart]! });
  }

  /** Skip a processing instruction (positioned after `<?`). */
  private pi(): void {
    const start = this.i - 2;                // the `<?`, which is where expat puts this one
    // Unclosed comes first: expat reads the whole instruction before it can object to its target.
    if (this.s.indexOf("?>", this.i) === -1) { this.tokenStart = start; return this.eof(); }
    const target = this.name();
    // A target ends at white space or at the `?>` itself; anything else run up against it is not a token.
    if (this.at() === "?") { if (this.s[this.i + 1] !== ">") this.fail("not well-formed (invalid token)", this.i + 1); }
    else if (!isSpace(this.at())) this.fail("not well-formed (invalid token)");
    // `xml` is the declaration, out of place here; any other casing of it is reserved, and so not a target at all.
    if (target === "xml") this.fail("XML or text declaration not at start of entity", start);
    if (target.toLowerCase() === "xml") this.fail("not well-formed (invalid token)");
    const data = this.skipPast("?>");
    this.events.push({ kind: "pi", target, data: data.replace(/^[ \t\r\n]+/, ""), end: this.off[this.i]!, begin: this.off[start]! });
  }

  /**
   * Skip a DOCTYPE declaration (positioned after `<!DOCTYPE`), including any internal subset.
   *
   * Skipping is not parsing, but outside the internal subset the declaration is short enough to follow: a name,
   * then `SYSTEM` or `PUBLIC` and their literals. When `strict`, a word out of place there is the syntax error
   * expat makes of it, and input that ends there ends the way expat says it does — in a literal an unclosed token,
   * anywhere else a document with no element. A reader that parses the declaration itself asks for neither.
   */
  private doctype(strict = false): void {
    let depth = 0;
    // What a name outside the subset would be: 0 the document type's, 1 SYSTEM or PUBLIC, after that a mistake.
    let stage = 0;
    for (;;) {
      if (this.i >= this.s.length) return this.eof(strict && depth === 0 ? "no element found" : "unclosed token");
      if (strict && depth === 0 && isNameStart(this.s[this.i]!)) {
        const start = this.i;
        while (this.i < this.s.length && isNameChar(this.s[this.i]!)) this.i++;
        const word = this.s.slice(start, this.i);
        if (stage === 1 ? word !== "SYSTEM" && word !== "PUBLIC" : stage > 1) return this.fail("syntax error", start);
        stage++;
        continue;
      }
      const c = this.s[this.i++]!;
      if (c === "[") depth++;
      else if (c === "]") depth--;
      else if (c === '"' || c === "'") {
        if (strict && depth === 0 && this.s.indexOf(c, this.i) < 0) return this.fail("unclosed token", this.i - 1, true);
        this.skipPast(c);
      } else if (c === ">" && depth <= 0) return;
    }
  }

  /** Report the character data read so far, if there is any. */
  private flushText(): void {
    if (this.acc !== "") this.events.push({ kind: "text", data: this.acc, end: this.off[this.i]! });
    this.acc = "";
  }

  /** Character data up to the next `<`, expanding references and normalising line ends. */
  private text(): void {
    this.acc = "";
    while (this.i < this.s.length && this.s[this.i] !== "<") {
      const c = this.s[this.i]!;
      if (c === "&") {
        const amp = this.i;
        let text: string;
        try {
          text = this.reference();
        } catch (e) {
          // Expat has already handed over the text that came before a reference it then refuses.
          if (this.prolog && e instanceof Stop && this.acc !== "") this.events.push({ kind: "text", data: this.acc, end: this.off[Math.min(amp, this.s.length)]! });
          this.acc = "";
          throw e;
        }
        this.acc += text;
        continue;
      }
      // Expat points at the `>` of the `]]>` that may not appear in content.
      if (c === "]" && this.startsWith("]]>")) return this.fail("not well-formed (invalid token)", this.i + 2);
      if (!isXmlChar(c.codePointAt(0)!)) return this.fail("not well-formed (invalid token)");
      if (c === "\r") { this.acc += "\n"; if (this.s[this.i + 1] === "\n") this.i++; } else this.acc += c;
      this.i++;
    }
    this.flushText();
  }

  /**
   * The document type declaration, reported rather than skipped (positioned at `<!DOCTYPE`). Its end is found the
   * lenient way, which is enough to say when an incremental parser would have seen all of it; the reader of the
   * event parses it properly and moves the scanner to where it really ends.
   */
  private *reportDoctype(): Generator<void> {
    const at = this.i + 9;
    this.i = at;
    let unclosed: Stop | null = null;
    try {
      this.doctype();
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      unclosed = e;
      this.i = this.s.length;
    }
    this.resumed = false;
    this.events.push({ kind: "doctype", at, end: this.off[this.i]! });
    yield;
    if (unclosed !== null && !this.resumed) throw unclosed;
  }

  /** Scan the whole document, pausing after each construct so that a reader can keep pace with it. */
  *run(): Generator<void> {
    // `<?xml` at the very start is the declaration whether or not anything follows it: `<?xml?>` is a declaration
    // that lacks `version`, not a processing instruction named `xml`.
    if (this.startsWith("<?xml") && (isSpace(this.s[this.i + 5] ?? "") || this.s.startsWith("?>", this.i + 5))) {
      const decl = this.skipPast("?>");
      this.checkDeclaration(decl);
      if (this.prolog) {
        const pseudo = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(decl);
        const [version, encoding, standalone] = ["version", "encoding", "standalone"].map((name) => { const m = pseudo(name); return m === null ? null : (m[1] ?? m[2])!; });
        this.events.push({ kind: "xmldecl", version: version!, encoding: encoding!, standalone: standalone === null ? null : standalone === "yes", end: this.off[this.i]!, begin: this.off[0]! });
        yield;
      }
    }
    let seenRoot = false;
    // Outside the document element, expat's own prolog tokenizer decides what the next token is; which of its
    // complaints follows depends only on that and on whether the document element has been seen.
    for (;;) {
      const token = nextPrologToken(this.s, this.i);
      this.i = token.start;
      this.tokenStart = token.start;
      if (token.kind === "eof") { this.i = this.s.length; break; }
      if (token.kind === "comment" || token.kind === "pi") {
        // Scanned again the long way, so that a malformed comment or processing instruction is reported as it
        // always was. A declaration out here is not a processing instruction: before the document element it is
        // one in the wrong place, and after it, expat has stopped looking for one and calls it junk.
        if (token.kind === "comment") { this.i += 4; this.comment(); }
        else if (seenRoot && /^<\?xml($|[\s?])/.test(this.s.slice(this.i, this.i + 7))) {
          return this.fail("junk after document element", token.start);
        } else { this.i += 2; this.pi(); }
        yield;
        continue;
      }
      if (token.kind === "startTag") {
        if (seenRoot) return this.fail("junk after document element", token.start);
        seenRoot = true;
        this.i = token.start + 1;
        this.startTag();
        yield;
        yield* this.content();
        continue;
      }
      if (token.kind === "unclosed") return this.eof();
      if (token.kind === "paramEntity") {
        // A parameter entity reference belongs inside a declaration's internal subset, nowhere else.
        if (!seenRoot) return this.fail("illegal parameter entity reference", token.start);
        return this.fail("junk after document element", token.start);
      }
      if (token.kind === "invalid") return this.fail("not well-formed (invalid token)", token.at);
      // A well-formed token in the wrong place: a declaration before the document element may still be the
      // doctype, which is allowed there and has its own checks.
      if (!seenRoot && this.startsWith("<!DOCTYPE")) {
        if (this.prolog) yield* this.reportDoctype();
        else { this.i += 9; this.doctype(true); }
        continue;
      }
      // A name, a literal or a lone bracket that runs up to the end of the input may yet turn out to be the
      // start of something longer, so an incremental parser says nothing about it until it knows there is no more.
      const mayGrow = token.end >= this.s.length && !/[>(,[|]$/.test(this.s.slice(token.start, token.end));
      return this.fail(seenRoot ? "junk after document element" : "syntax error", token.start, mayGrow);
    }
    if (!seenRoot) this.eof("no element found");
  }

  /** Content of the root element, until it is closed. */
  private *content(): Generator<void> {
    while (this.open.length > 0) {
      if (!this.contentStep()) return this.eof("no element found");
      yield;
    }
  }

  /**
   * One step through content: the character data up to the next `<`, and the construct that begins there.
   *
   * @returns False when the input ran out before another construct began.
   */
  private contentStep(): boolean {
    this.text();
    if (this.i >= this.s.length) return false;
    this.tokenStart = this.i;
    this.i++; // the "<"
    if (this.startsWith("!--")) { this.i += 3; this.comment(); }
    else if (this.startsWith("!") && !this.startsWith("![CDATA[")) {
      // `<!` in content has to go on to be a comment or a CDATA section, and expat points at the first
      // character that says it will not.
      const want = this.s[this.i + 1] === "[" ? "![CDATA[" : "!--";
      // Expat waits for all six characters of `CDATA[` before it compares any of them.
      if (want.length > 3 && this.i + want.length > this.s.length) return this.eof();
      let k = 1;
      while (k < want.length && this.s[this.i + k] === want[k]) k++;
      return this.i + k >= this.s.length ? this.eof() : this.fail("not well-formed (invalid token)", this.i + k);
    } else if (this.startsWith("![CDATA[")) {
      this.i += 8;
      const body = this.skipPast("]]>", "unclosed CDATA section").replace(/\r\n?/g, "\n");
      if (body) this.events.push({ kind: "text", data: body, end: this.off[this.i]!, cdata: true });
    } else if (this.startsWith("?")) { this.i++; this.pi(); }
    else if (this.startsWith("/")) { this.i++; this.endTag(); }
    else this.startTag();
    return true;
  }

  result(): XmlEvent[] { return this.events; }
}

/**
 * Where a decoded document stops being readable, as the problem expat reports for it.
 *
 * @param bytes - The document. @param badAt - The byte that could not be decoded, when one was found.
 * @returns The problem.
 */
export function undecodable(bytes: Uint8Array, badAt: number | undefined): XmlProblem {
  // The bytes before the bad one decode, and counting the lines and characters in them is where expat points.
  const good = badAt === undefined ? "" : new TextDecoder("utf-8").decode(bytes.subarray(0, badAt));
  const nl = good.lastIndexOf("\n");
  const line = badAt === undefined ? 1 : good.split("\n").length;
  const column = badAt === undefined ? 0 : Array.from(good.slice(nl + 1)).length;
  const reason = "not well-formed (invalid token)";
  return { message: `<unknown>:${line}:${column}: ${reason}`, reason, line, column, at: badAt ?? 1, atEnd: false };
}

/**
 * Scan a document.
 *
 * @param bytes - The document's bytes.
 * @returns The events up to the first problem, and that problem if there is one.
 * @example
 * ```ts
 * scanXml(new TextEncoder().encode("<a x='1'>hi</a>")).events.length;   // 3
 * ```
 */
export function scanXml(bytes: Uint8Array, options: ScanOptions = {}): XmlScan {
  const { text, offsets, badAt } = decodeDocument(bytes, options.ignoreDeclaredEncoding ?? false);
  if (text === null) return { events: [], problem: undecodable(bytes, badAt), size: bytes.length };
  const scanner = new Scanner(text, offsets, options.namespaces ?? true, options.prolog ?? false);
  let problem: XmlProblem | null = null;
  try {
    for (const _ of scanner.run()) { /* a whole scan takes every step at once */ }
  } catch (e) {
    if (e instanceof Stop) problem = e.problem;
    else throw e;
  }
  return { events: scanner.result(), problem, size: bytes.length };
}
