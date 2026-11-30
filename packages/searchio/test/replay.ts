/**
 * The replay of Bio.SearchIO's format cases, which every format's test shares (reference/golden/searchio_cases.py
 * is the other half).
 *
 * Each case is a file and what Biopython made of it: every QueryResult, hit, HSP and fragment with what was set on
 * it and what it prints — or the exception, with its message, and what came before it. Writing is compared to the
 * character, including what had been written when a writer gave up.
 */
import { readFileSync } from "node:fs";
import { BgzfWriter } from "@biolibs/bgzf";
import { captureWarnings, sha1 } from "@biolibs/core";
import { type HSP, type HSPFragment, type Hit, type QueryResult, TextSink, camel, convert, index, parse, read, setAttr, toDict, write, type IndexOptions, type ParseOptions, type WriteOptions } from "@biolibs/searchio";
import { SeqRecord } from "@biolibs/seqrecord";
import { describe, expect, it } from "vitest";

export type Json = unknown;
export interface Exc { type: string; msg: string }
export type Src = number | { base: number; edit: [string, number, string | number | null] };
export interface Case { kind: string; src: Src; fmt: string; opts: { [k: string]: Json }; [key: string]: Json }
type Loose = { [name: string]: unknown };

/** A golden file: its texts, and the cases that point to them. */
export interface Golden { texts: string[]; cases: Case[] }
let golden: Golden;

/**
 * The file a case is about.
 *
 * @param src - A text, or a text and what was done to one of its lines.
 * @param from - The golden file the case is from; the one being replayed when not given.
 * @returns The file.
 */
export function textOf(src: Src, from: Golden = golden): string {
  const golden = from;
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
export const normal = (e: Exc | undefined): Exc | undefined => (e !== undefined && (e.type === "AttributeError" || e.type === "TypeError") ? { type: "AttributeError", msg: "" } : e);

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

/** Python's keyword arguments as the port's options: in camel case, and without the underscore Biopython gives one of them (`_fmt`). */
const options = (opts: { [k: string]: Json } | undefined): ParseOptions & WriteOptions => Object.fromEntries(Object.entries(opts ?? {}).map(([k, v]) => [camel(k).replace(/^_/, ""), v]));

/** What a call came to: nothing, or the exception. */
export function outcome<T>(fn: () => T): { value?: T; exc?: Exc; warnings?: Json } {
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
const INDEX_KEYS: { [name: string]: (key: string) => string } = { upper: (k) => k.toUpperCase(), same: () => "same", first: (k) => k.split("|")[0]! };
const cases = (kind: string) => golden.cases.map((c, n) => [n, c] as const).filter(([, c]) => c.kind === kind);
/** A file as text or as bytes, turn about: the readers take either. */
/** Bytes from the hex a case carries. */
const unhex = (hex: string): Uint8Array => Uint8Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16));

/**
 * Text as a BGZF file, as the generator's `bgzipped` writes one: in one go if `step` is 0, or `step` bytes to a
 * block. The bgzf package's writer gives Biopython's bytes, which its own golden cases hold it to.
 */
function bgzipped(text: string, step: number): Uint8Array {
  const data = new TextEncoder().encode(text);
  const writer = new BgzfWriter();
  if (step === 0) writer.write(data);
  else for (let i = 0; i < data.length; i += step) { writer.write(data.subarray(i, i + step)); writer.flush(); }
  writer.close();
  return writer.getvalue();
}

const given = (text: string, n: number): string | Uint8Array => (n % 2 === 0 ? text : new TextEncoder().encode(text));

/**
 * Define the tests that replay one golden file.
 *
 * @param name - The file, in `test/golden/`, without `.json`.
 * @param title - What to call the tests.
 * @returns The golden file, for the tests a format adds of its own.
 */
export function replay(name: string, title: string): Golden {
  const loaded = JSON.parse(readFileSync(new URL(`./golden/${name}.json`, import.meta.url), "utf8")) as Golden;
  describe(title, () => {
    it("parse", () => {
      golden = loaded;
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
      golden = loaded;
      for (const [n, c] of cases("read")) {
        if (c.hang === true) continue;
        const got = outcome(() => dump(read(given(textOf(c.src), n), c.fmt, options(c.opts)), true));
        expect({ out: got.value, exc: got.exc }, `case ${n}`).toEqual({ out: c.out, exc: normal(c.exc as Exc | undefined) });
      }
    });

    it("toDict", () => {
      golden = loaded;
      for (const [n, c] of cases("todict")) {
        if (c.hang === true) continue;
        const key = c.key === null ? null : KEYS[c.key as string]!;
        const got = outcome(() => Array.from(toDict(parse(textOf(c.src), c.fmt, options(c.opts)), key), ([k, v]) => [k, String(v)]));
        expect({ out: got.value, exc: got.exc }, `case ${n}`).toEqual({ out: dec(c.out), exc: normal(c.exc as Exc | undefined) });
      }
    });

    it("write", () => {
      golden = loaded;
      for (const [n, c] of cases("write")) {
        if (c.hang === true) continue;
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
      golden = loaded;
      for (const [n, c] of cases("convert")) {
        if (c.hang === true) continue;
        const sink = new TextSink();
        const got = outcome(() => convert(given(textOf(c.src), n), c.in as string, sink, c.fmt, options(c.in_opts as { [k: string]: Json }), options(c.opts)));
        expect({ counts: got.value, exc: got.exc }, `case ${n}`).toEqual({ counts: c.counts, exc: normal(c.exc as Exc | undefined) });
        expect(sink.getvalue(), `case ${n}`).toBe(golden.texts[c.written as number]);
      }
    });
    it("index", () => {
      golden = loaded;
      const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      for (const [n, c] of cases("index")) {
        if (c.hang === true) continue;
        const keyFunction = c.key === null ? null : INDEX_KEYS[c.key as string]!;
        const got = outcome(() => {
          // A case may give the file as bytes, or ask for its text as BGZF with so many bytes to a block.
          const source = c.hex !== undefined ? unhex(c.hex as string) : c.bgzf !== undefined ? bgzipped(textOf(c.src), c.bgzf as number) : textOf(c.src);
          const idx = index(source, c.fmt, { ...(options(c.opts) as IndexOptions), keyFunction, name: "FILE" });
          const entries = [...idx.keys()].map((k) => {
            const entry: { [name: string]: Json } = {};
            try {
              const raw = idx.getRaw(k);
              entry.raw = [raw.length, hex(sha1(raw))];
            } catch (e) {
              entry.raw_exc = normal(excOf(e));
            }
            try {
              const qresult = idx.get(k);
              entry.get = [String(qresult), Array.from(qresult, (hit) => [hit.id, hit.length])];
              entry.again = idx.get(k) === qresult;
            } catch (e) {
              entry.get_exc = normal(excOf(e));
            }
            return entry;
          });
          let missing: Json;
          try {
            idx.get("no such key");
          } catch (e) {
            missing = normal(excOf(e));
          }
          return { repr: idx.repr(), str: String(idx), len: idx.size, keys: [...idx.keys()], entries, missing, has: idx.has("no such key") };
        });
        const out = c.out as { entries: { [name: string]: Json }[]; missing?: Exc } | undefined;
        const wanted = out === undefined ? undefined : {
          ...out, missing: normal(out.missing),
          entries: out.entries.map((e) => ({ ...e, ...(e.raw_exc !== undefined ? { raw_exc: normal(e.raw_exc as Exc) } : {}), ...(e.get_exc !== undefined ? { get_exc: normal(e.get_exc as Exc) } : {}) })),
        };
        expect({ out: got.value, exc: got.exc }, `case ${n}: ${c.fmt} ${JSON.stringify(c.src ?? c.hex).slice(0, 60)} ${JSON.stringify(c.opts)} ${String(c.key)} bgzf ${String(c.bgzf)}`).toEqual({ out: wanted, exc: normal(c.exc as Exc | undefined) });
      }
    });
  });
  return loaded;
}
