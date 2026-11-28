/**
 * The XML scanner run a step at a time, for a reader that has to act on one part of a document before the next
 * part is scanned: `XmlPullScanner`.
 */

import { decodeDocument } from "./xml-chars.js";
import { Scanner, Stop, undecodable } from "./xml-scanner.js";
import type { ScanOptions, XmlDtd, XmlEvent, XmlProblem } from "./xml-types.js";

/**
 * A scan that is run a step at a time: each call to {@link XmlPullScanner.next} reads only as far as the next
 * event. That lets a reader act on the document type declaration before the document element is scanned, which
 * is how a DTD's entities and default attributes come to apply to the elements that follow it.
 *
 * @example
 * ```ts
 * const pull = new XmlPullScanner(new TextEncoder().encode("<?xml version='1.0'?><a>hi</a>"), { prolog: true });
 * pull.next()?.kind;   // "xmldecl"
 * pull.next()?.kind;   // "start"
 * ```
 */
export class XmlPullScanner {
  /** The first well-formedness problem, once the scan has reached it. */
  problem: XmlProblem | null = null;
  /** Number of bytes in the document. */
  readonly size: number;
  private readonly scanner: Scanner | null;
  private readonly steps: Generator<void> | null;
  private taken = 0;
  private done = false;

  /** @param bytes - The document's bytes. @param options - As for {@link scanXml}. */
  constructor(bytes: Uint8Array, options: ScanOptions = {}) {
    this.size = bytes.length;
    const { text, offsets, badAt } = decodeDocument(bytes, options.ignoreDeclaredEncoding ?? false);
    if (text === null) {
      this.problem = undecodable(bytes, badAt);
      this.scanner = null;
      this.steps = null;
      this.done = true;
      return;
    }
    this.scanner = new Scanner(text, offsets, options.namespaces ?? true, options.prolog ?? false, options.namespaceSeparator);
    this.steps = this.scanner.run();
  }

  /** The decoded document, which a `doctype` event's `at` is an index into; empty when it could not be decoded. */
  get text(): string {
    return this.scanner?.s ?? "";
  }

  /**
   * The next event.
   *
   * @returns The event, or null when the document has ended or {@link XmlPullScanner.problem} has been found.
   */
  next(): XmlEvent | null {
    const scanner = this.scanner;
    if (scanner === null || this.steps === null) return null;
    while (this.taken >= scanner.events.length) {
      if (this.done) return null;
      try {
        if (this.steps.next().done) this.done = true;
      } catch (e) {
        if (!(e instanceof Stop)) throw e;
        this.problem = e.problem;
        this.done = true;
      }
    }
    return scanner.events[this.taken++]!;
  }

  /**
   * Give the scanner what the document type declared. It applies to everything scanned afterwards.
   *
   * @param dtd - The entities and attribute defaults, which may go on being added to.
   */
  setDtd(dtd: XmlDtd): void {
    if (this.scanner !== null) this.scanner.dtd = dtd;
  }

  /**
   * Carry on from a different place: for the reader of a `doctype` event, which parses the declaration itself.
   *
   * @param index - The character to scan from, as an index into {@link XmlPullScanner.text}.
   */
  seek(index: number): void {
    if (this.scanner === null) return;
    this.scanner.i = index;
    this.scanner.resumed = true;
  }

  /**
   * End the scan with a problem the reader found: for the reader of a `doctype` event, when the declaration is
   * not well-formed.
   *
   * @param reason - Expat's wording. @param index - The character to blame.
   * @param atEnd - Whether the problem is only that the document stops too soon.
   */
  stop(reason: string, index: number, atEnd = false): void {
    this.problem = { ...this.problemAt(reason, index), atEnd };
    if (atEnd) this.problem.at = this.size;
    this.done = true;
    if (this.scanner !== null) this.taken = this.scanner.events.length;
  }

  /**
   * The problem expat would report at a character of the document, for a reader that finds one itself.
   *
   * @param reason - Expat's wording. @param index - The character to blame.
   * @returns The problem, positioned as the scanner positions its own.
   */
  problemAt(reason: string, index: number): XmlProblem {
    try {
      return this.scanner!.fail(reason, index);
    } catch (e) {
      if (e instanceof Stop) return e.problem;
      throw e;
    }
  }
}
