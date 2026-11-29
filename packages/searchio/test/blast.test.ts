/**
 * Replays the golden cases for Bio.SearchIO's functions and its BLAST formats
 * (reference/golden/gen_searchio_blast_cases.py).
 *
 * Each case is a BLAST tabular or XML file and what Biopython made of it: every QueryResult, hit, HSP and
 * fragment with what was set on it and what it prints — or the exception, with its message, and what came before
 * it. Writing is compared to the character, including what had been written when a writer gave up.
 */
import { readFileSync } from "node:fs";
import { captureWarnings } from "@biolibs/core";
import { HSP, HSPFragment, Hit, QueryResult, TextSink, camel, convert, parse, read, setAttr, toDict, write, type ParseOptions, type WriteOptions } from "@biolibs/searchio";
import { SeqRecord } from "@biolibs/seqrecord";
import { describe, expect, it } from "vitest";

type Json = unknown;
interface Exc { type: string; msg: string }
type Src = number | { base: number; edit: [string, number, string | number | null] };
interface Case { kind: string; src: Src; fmt: string; opts: { [k: string]: Json }; [key: string]: Json }
type Loose = { [name: string]: unknown };

const golden = JSON.parse(readFileSync(new URL("./golden/blast.json", import.meta.url), "utf8")) as { texts: string[]; cases: Case[] };

/** The file a case is about. @param src - A text, or a text and what was done to one of its lines. @returns The file. */
function textOf(src: Src): string {
  if (typeof src === "number") return golden.texts[src]!;
  const lines = golden.texts[src.base]!.split("\n");
  const [how, i, value] = src.edit;
  if (how === "del") lines.splice(i, 1);
  else if (how === "sub") lines[i] = value as string;
  else lines.splice(i, lines.length - i, lines[i]!.slice(0, value as number));
  return lines.join("\n");
}

/** A recorded value as the port has it: a Python float is a number like any other. */
function dec(v: Json): Json {
  if (Array.isArray(v)) return v.map(dec);
  if (v !== null && typeof v === "object") {
    const o = v as { [k: string]: Json };
    if (typeof o.f === "string" && Object.keys(o).length === 1) return o.f === "inf" ? Infinity : o.f === "-inf" ? -Infinity : o.f === "nan" ? NaN : Number(o.f);
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, dec(x)]));
  }
  return v;
}

function enc(x: unknown): Json {
  if (x === null || typeof x === "boolean" || typeof x === "string" || typeof x === "number") return x;
  if (x instanceof SeqRecord) return { rec: [x.id, x.name, x.description, String(x.seq)], annotations: Array.from(x.annotations as Map<string, unknown>, ([k, v]) => [k, enc(v)]) };
  if (x instanceof Map) return { d: Array.from(x, ([k, v]) => [k, enc(v)]) };
  if (Array.isArray(x)) return x.map(enc);
  if (typeof x === "object" && Symbol.iterator in x) return { msa: Array.from(x as Iterable<SeqRecord>, (r) => [r.id, String(r.seq)]) };
  throw new Error(`cannot encode ${String(x)}`);
}

const excOf = (e: unknown): Exc => ({ type: (e as Error).name, msg: (e as Error).message });
/** Python has two spells for "that was not there", and words them differently between releases: only that one was cast is compared. */
const normal = (e: Exc | undefined): Exc | undefined => (e !== undefined && (e.type === "AttributeError" || e.type === "TypeError") ? { type: "AttributeError", msg: "" } : e);

/** The attributes an object was given, by name, in name order. */
const publicVars = (o: object): Json =>
  Object.keys(o).filter((k) => !k.startsWith("_") && (o as Loose)[k] !== undefined).sort().map((k) => [k, enc((o as Loose)[k])]);
const wantedVars = (vars: [string, Json][]): Json => vars.map(([k, v]) => [camel(k), dec(v)] as [string, Json]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

function probe(o: object, names: string[]): Json {
  const out: { [name: string]: Json } = {};
  for (const name of names) {
    try {
      const value = (o as Loose)[camel(name)];
      out[name] = value === undefined ? { exc: { type: "AttributeError", msg: "" } } : { v: enc(value) };
    } catch (e) {
      out[name] = { exc: normal(excOf(e)) };
    }
  }
  return out;
}
const wantedProbe = (props: { [name: string]: { v?: Json; exc?: Exc } }): Json =>
  Object.fromEntries(Object.entries(props).map(([name, r]) => [name, r.exc !== undefined ? { exc: normal(r.exc) } : { v: dec(r.v) }]));

const FRAG_PROPS = ["hit_id", "query_id", "hit_description", "query_description", "hit_start", "hit_end", "query_start", "query_end", "hit_strand", "query_strand", "hit_frame",
  "query_frame", "hit_span", "query_span", "aln_span", "molecule_type", "hit", "query", "aln", "aln_annotation"];

function dump(qresult: QueryResult, light: boolean): Json {
  if (light) return { str: String(qresult), hits: Array.from(qresult, (hit) => [String(hit), Array.from(hit, String)]) };
  return {
    vars: publicVars(qresult), props: probe(qresult, ["id", "description", "hit_keys"]), str: String(qresult), repr: qresult.repr(),
    hits: Array.from(qresult, (hit: Hit) => ({
      vars: publicVars(hit), props: probe(hit, ["id", "description", "id_all", "description_all", "query_id", "query_description"]), str: String(hit),
      hsps: Array.from(hit, (hsp: HSP) => ({
        vars: publicVars(hsp), str: String(hsp), repr: hsp.repr(),
        frags: Array.from(hsp, (frag: HSPFragment) => ({ props: probe(frag, FRAG_PROPS), vars: publicVars(frag), str: String(frag) })),
      })),
    })),
  };
}
/** A recorded dump, put the way {@link dump} puts one. */
function wantedDump(d: Json, light: boolean): Json {
  if (light) return d;
  const q = d as { vars: [string, Json][]; props: never; str: string; repr: string; hits: { vars: [string, Json][]; props: never; str: string; hsps: { vars: [string, Json][]; str: string; repr: string; frags: { props: never; vars: [string, Json][]; str: string }[] }[] }[] };
  return {
    vars: wantedVars(q.vars), props: wantedProbe(q.props), str: q.str, repr: q.repr,
    hits: q.hits.map((hit) => ({
      vars: wantedVars(hit.vars), props: wantedProbe(hit.props), str: hit.str,
      hsps: hit.hsps.map((hsp) => ({ vars: wantedVars(hsp.vars), str: hsp.str, repr: hsp.repr, frags: hsp.frags.map((f) => ({ props: wantedProbe(f.props), vars: wantedVars(f.vars), str: f.str })) })),
    })),
  };
}

/** Python's keyword arguments as the port's options. */
const options = (opts: { [k: string]: Json } | undefined): ParseOptions & WriteOptions => Object.fromEntries(Object.entries(opts ?? {}).map(([k, v]) => [camel(k), v]));

/** What a call came to: nothing, or the exception. */
function outcome<T>(fn: () => T): { value?: T; exc?: Exc; warnings?: Json } {
  const caught = captureWarnings(fn);
  const out: { value?: T; exc?: Exc; warnings?: Json } = caught.error !== undefined ? { exc: normal(excOf(caught.error)) } : { value: caught.result as T };
  if (caught.warnings.length > 0) out.warnings = caught.warnings.map((w) => [w.category, w.message]);
  return out;
}

/** Do to parsed QueryResults what a case says. */
function alter(qresults: QueryResult[], edits: [string, number[], string, Json][]): void {
  for (const [how, path, attr, value] of edits) {
    let obj: object = qresults[path[0]!]!;
    for (const i of path.slice(1)) obj = (obj as { get(i: number): object }).get(i);
    if (how === "set") setAttr(obj, attr, dec(value));
    else if (how === "del") delete (obj as Loose)[camel(attr)];
    else (obj as HSPFragment).alnAnnotation.delete("similarity");
  }
}

const KEYS: { [name: string]: (q: QueryResult) => unknown } = { upper: (q) => (q.id as string).toUpperCase(), same: () => "same", len: (q) => q.length, desc: (q) => q.description };
const cases = (kind: string) => golden.cases.map((c, n) => [n, c] as const).filter(([, c]) => c.kind === kind);
/** A file as text or as bytes, turn about: the readers take either. */
const given = (text: string, n: number): string | Uint8Array => (n % 2 === 0 ? text : new TextEncoder().encode(text));

describe("Bio.SearchIO BLAST formats (golden)", () => {
  it("parse", () => {
    for (const [n, c] of cases("parse")) {
      if (c.hang === true) continue;
      const light = c.light as boolean;
      const out: Json[] = [];
      const got = outcome(() => {
        for (const qresult of parse(given(textOf(c.src), n), c.fmt, options(c.opts))) out.push(dump(qresult, light));
      });
      const wanted = { out: (c.out as Json[]).map((d) => wantedDump(d, light)), exc: normal(c.exc as Exc | undefined), warnings: c.warnings };
      expect({ out, exc: got.exc, warnings: got.warnings }, `case ${n}: ${c.fmt} ${JSON.stringify(c.src).slice(0, 80)} ${JSON.stringify(c.opts)}`).toEqual(wanted);
    }
  });

  it("read", () => {
    for (const [n, c] of cases("read")) {
      const got = outcome(() => dump(read(given(textOf(c.src), n), c.fmt, options(c.opts)), true));
      expect({ out: got.value, exc: got.exc }, `case ${n}`).toEqual({ out: c.out, exc: normal(c.exc as Exc | undefined) });
    }
  });

  it("toDict", () => {
    for (const [n, c] of cases("todict")) {
      const key = c.key === null ? null : KEYS[c.key as string]!;
      const got = outcome(() => Array.from(toDict(parse(textOf(c.src), c.fmt, options(c.opts)), key), ([k, v]) => [k, String(v)]));
      expect({ out: got.value, exc: got.exc }, `case ${n}`).toEqual({ out: dec(c.out), exc: normal(c.exc as Exc | undefined) });
    }
  });

  it("formats that are not formats", () => {
    const tab = "q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1\n";
    for (const [n, c] of cases("format")) {
      const format = c.format as string | null;
      const got = outcome(() => {
        if (c.fn === "parse") return [...parse(tab, format)];
        if (c.fn === "read") return read(tab, format);
        if (c.fn === "write") return write([], new TextSink(), format);
        if (c.fn === "convert_in") return convert(tab, format, new TextSink(), "blast-tab");
        return convert(tab, "blast-tab", new TextSink(), format);
      });
      expect(got.exc, `case ${n}: ${String(c.fn)} ${JSON.stringify(format)}`).toEqual(normal(c.exc as Exc | undefined));
    }
  });

  it("write", () => {
    for (const [n, c] of cases("write")) {
      let qresults = captureWarnings(() => [...parse(textOf(c.src), c.in as string, options(c.in_opts as { [k: string]: Json }))]).result!;
      if (c.take !== null) qresults = qresults.slice(0, c.take as number);
      alter(qresults, c.edits as [string, number[], string, Json][]);
      const sink = new TextSink();
      const got = outcome(() => write(c.single === true ? qresults[0]! : qresults, sink, c.fmt, options(c.opts)));
      const label = `case ${n}: ${String(c.in)} -> ${c.fmt} ${JSON.stringify(c.opts)} ${JSON.stringify(c.edits)}`;
      expect({ counts: got.value, exc: got.exc }, label).toEqual({ counts: c.counts, exc: normal(c.exc as Exc | undefined) });
      expect(sink.getvalue(), label).toBe(golden.texts[c.written as number]);
    }
  });

  it("convert", () => {
    for (const [n, c] of cases("convert")) {
      const sink = new TextSink();
      const got = outcome(() => convert(given(textOf(c.src), n), c.in as string, sink, c.fmt, options(c.in_opts as { [k: string]: Json }), options(c.opts)));
      expect({ counts: got.value, exc: got.exc }, `case ${n}`).toEqual({ counts: c.counts, exc: normal(c.exc as Exc | undefined) });
      expect(sink.getvalue(), `case ${n}`).toBe(golden.texts[c.written as number]);
    }
  });

  it("the model classes are the ones the readers make", () => {
    const qresult = read("q1\th1\t100.00\t4\t0\t0\t1\t4\t10\t13\t1e-5\t20.0\n", "blast-tab");
    expect(qresult).toBeInstanceOf(QueryResult);
    expect(qresult.get(0)).toBeInstanceOf(Hit);
    expect(qresult.get(0).get(0)).toBeInstanceOf(HSP);
    expect(qresult.get(0).get(0).get(0)).toBeInstanceOf(HSPFragment);
  });
});
