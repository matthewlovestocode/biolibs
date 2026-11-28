/**
 * Replays the Bio.Entrez.read and Bio.Entrez.parse golden cases (reference/golden/gen_entrezparser_cases.py).
 *
 * Each case is a document and the options it was read with, and what Biopython made of it: every element with
 * its tag, attributes, key and allowed tags, and the repr of the whole — or the exception, with its message.
 * For `parse` the records it yielded before failing are part of the answer. No case touches the network.
 */
import { readFileSync } from "node:fs";
import { sha1 } from "@biolibs/core";
import { DataHandler, DictionaryElement, type EntrezElement, ErrorElement, IntegerElement, ListElement, NoneElement, OrderedListElement, StringElement,
  parse, read, reprElement } from "@biolibs/entrez";
import { describe, expect, it } from "vitest";

interface Exc { type: string; msg: string }
interface Outcome { value?: unknown; repr?: string; exc?: Exc; records?: { value: unknown; repr: string }[] }
interface Case extends Outcome { kind: string; fn: "read" | "parse"; xml: string; validate: boolean; escape: boolean; ignore_errors: boolean; text: boolean }
interface Bundled { name: string; exc: Exc | null; elements: number; sha1: string }

const golden = JSON.parse(readFileSync(new URL("./golden/entrez-parser.json", import.meta.url), "utf8")) as { cases: Case[]; bundled: Bundled[]; none_equality: boolean[] };
const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** A set of tags in the generator's order: None first, then by name. @param s - The set. @returns It as a list, or null. */
function tags(s: ReadonlySet<string | null> | null): (string | null)[] | null {
  if (s === null) return null;
  return [...s].sort((a, b) => (a === null ? (b === null ? 0 : -1) : b === null ? 1 : a < b ? -1 : a > b ? 1 : 0));
}

/** An element in the generator's encoding. @param x - What the port built. @returns It, as JSON. */
function enc(x: EntrezElement | EntrezElement[] | null): unknown {
  if (x === null) return null;
  let out: Record<string, unknown>;
  if (x instanceof NoneElement) out = { t: "none", tag: x.tag, attrs: [...x.attributes] };
  else if (x instanceof IntegerElement) out = { t: "int", v: String(x.big), tag: x.tag, attrs: [...x.attributes] };
  else if (x instanceof ErrorElement) out = { t: "error", v: x.valueOf(), tag: x.tag };
  else if (x instanceof StringElement) out = { t: "str", v: x.valueOf(), tag: x.tag, attrs: [...x.attributes] };
  else if (x instanceof OrderedListElement) out = { t: "olist", v: Array.from(x, (group) => group.map(enc)), tag: x.tag, attrs: [...x.attributes], allowed: tags(x.allowedTags), first: x.firstTag };
  else if (x instanceof ListElement) out = { t: "list", v: Array.from(x, enc), tag: x.tag, attrs: [...x.attributes], allowed: tags(x.allowedTags) };
  else if (x instanceof DictionaryElement) out = { t: "dict", v: Array.from(x, ([k, v]) => [k, enc(v)]), tag: x.tag, attrs: [...x.attributes], allowed: tags(x.allowedTags), repeated: tags(x.repeatedTags) };
  else return { t: "plain", v: x.map(enc) };
  if (x.key !== undefined) out.key = x.key;
  return out;
}

/** An error as the generator records one. @param e - What was thrown. @returns Its type and message. */
function exc(e: unknown): Exc {
  const error = e as Error;
  return { type: error.name, msg: error.message };
}

/** Run one case through the port. @param c - The case. @returns The outcome, in the generator's shape. */
function run(c: Case): Outcome {
  const options = { validate: c.validate, escape: c.escape, ignoreErrors: c.ignore_errors };
  // A text-mode stream in Python is a string here: the same thing, bytes that somebody has already decoded.
  const source = c.text ? c.xml : latin1(c.xml);
  const out: Outcome = {};
  if (c.fn === "read") {
    try {
      const value = read(source, options);
      out.value = enc(value);
      out.repr = value.repr();
    } catch (e) {
      out.exc = exc(e);
    }
    return out;
  }
  const records: { value: unknown; repr: string }[] = [];
  try {
    for (const record of parse(source, options)) records.push({ value: enc(record), repr: reprElement(record) });
  } catch (e) {
    out.exc = exc(e);
  }
  out.records = records;
  return out;
}

/**
 * Python reaches for an attribute of `None` where a typed port throws a `TypeError`, and words it differently
 * from one release to the next: the two count as the same error, and only that it happened is compared.
 */
function normal(o: Outcome): Outcome {
  if (o.exc !== undefined && (o.exc.type === "AttributeError" || o.exc.type === "TypeError")) return { ...o, exc: { type: "AttributeError", msg: "" } };
  return o;
}

describe(`Bio.Entrez.Parser: parity with Biopython`, () => {
  for (const kind of [...new Set(golden.cases.map((c) => c.kind))]) {
    for (const fn of ["read", "parse"] as const) {
      const cases = golden.cases.filter((c) => c.kind === kind && c.fn === fn);
      it(`${fn}: ${kind} (${cases.length} cases)`, () => {
        for (const c of cases) {
          const { kind: _k, fn: _f, xml, validate, escape, ignore_errors, text, ...want } = c;
          expect(normal(run(c)), JSON.stringify({ xml, validate, escape, ignore_errors, text })).toEqual(normal(want));
        }
      });
    }
  }

  it("NoneElement equals any NoneElement and nothing else", () => {
    const none = [new NoneElement("Item", new Map(), "a"), new NoneElement("Other", new Map([["x", "y"]]), "b")];
    expect([none[0]!.equals(none[1]), none[0]!.equals(none[0]), none[0]!.equals(null), none[0]!.equals(0), none[0]!.equals(""), none[0]!.equals([])]).toEqual(golden.none_equality);
  });

  it(`elementDecl on every DTD Biopython ships (${golden.bundled.length})`, () => {
    for (const b of golden.bundled) {
      const xml = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE x SYSTEM "https://www.ncbi.nlm.nih.gov/dtd/${b.name}">\n<x/>`);
      const handler = new DataHandler(false, false, false);
      let error: Exc | null = null;
      try {
        handler.read(xml);
      } catch (e) {
        error = exc(e);
      }
      expect(normal({ exc: error ?? undefined }), b.name).toEqual(normal({ exc: b.exc ?? undefined }));
      const constructors: Record<string, unknown> = {};
      for (const [name, how] of [...handler.constructors].sort(([a], [z]) => (a < z ? -1 : 1))) {
        constructors[name] = how.kind === "list" ? ["list", tags(how.allowedTags)] : how.kind === "dictionary" ? ["dictionary", tags(how.allowedTags), tags(how.repeatedTags)] : ["orderedList", tags(how.allowedTags), how.firstTag];
      }
      const strings: Record<string, unknown> = {};
      for (const [name, allowed] of [...handler.strings].sort(([a], [z]) => (a < z ? -1 : 1))) strings[name] = tags(allowed);
      const tables = { constructors, strings, items: [...handler.items].sort(), errors: [...handler.errors].sort() };
      expect(handler.constructors.size + handler.strings.size, b.name).toBe(b.elements);
      const digest = Array.from(sha1(new TextEncoder().encode(JSON.stringify(tables))), (x) => x.toString(16).padStart(2, "0")).join("");
      expect(digest, b.name).toBe(b.sha1);
    }
  });
});
