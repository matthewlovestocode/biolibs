/**
 * Replays the Bio.Blast.parse, read and write golden cases (reference/golden/gen_blastparser_cases.py).
 *
 * Each case is a BLAST XML document and what Biopython made of it: every record, hit and HSP with its numbers,
 * coordinates and sequences, and the `repr` and `str` of each — or the exception, with its message, and the
 * records that came before it. Writing is compared byte for byte.
 */
import { readFileSync } from "node:fs";
import { ByteWriter } from "@biolibs/align";
import { type HSP, type Hit, PyFloat, type Record as BlastRecord, Records, encodeReference, htmlEscape, htmlUnescape, parse, read, write } from "@biolibs/blast";
import { pyFloatRepr } from "@biolibs/core";
import type { SeqRecord } from "@biolibs/seqrecord";
import { describe, expect, it } from "vitest";

type Json = unknown;
interface Exc { type: string; msg: string }
interface Case { kind: string; fn: string; xml: number | null | { seed: string; edit: [number, number, string] }; [key: string]: Json }

const golden = JSON.parse(readFileSync(new URL("./golden/blast-parser.json", import.meta.url), "utf8")) as {
  texts: string[]; seeds: { [name: string]: string }; cases: Case[];
  html: { text: string; unescape: string; escape: string; reference: string | { exc: Exc } }[];
};
const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const fromLatin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join("");
const NAME = "blast.xml";

/** The document a case is about. @param c - The case. @returns Its bytes, as Latin-1 text. */
function textOf(c: Case): string {
  if (typeof c.xml === "number") return golden.texts[c.xml]!;
  const { seed, edit: [how, i, ch] } = c.xml as { seed: string; edit: [number, number, string] };
  const s = golden.seeds[seed]!;
  if (how === 0) return s.slice(0, i) + s.slice(i + 1);
  if (how === 1) return s.slice(0, i) + ch + s.slice(i);
  if (how === 2) return s.slice(0, i) + ch + s.slice(i + 1);
  return s.slice(0, i);
}

/** The keys whose values are Python floats: a port has one number type, and has to know which is which to print them. */
const FLOATS = new Set(["expect", "include", "kappa", "lambda", "entropy", "bit score", "evalue"]);
const num = (key: string, value: unknown): Json => {
  if (value instanceof PyFloat) return { f: value.repr() };
  return typeof value === "number" && FLOATS.has(key) ? { f: pyFloatRepr(value) } : value;
};
const encDict = (d: Map<string, unknown> | undefined | null): Json => (d === undefined || d === null ? null : Array.from(d, ([k, v]) => [k, num(k, v)]));

function encSeqRecord(r: SeqRecord | null | undefined): Json {
  if (r === null || r === undefined) return null;
  let length: number | null;
  try {
    length = r.length;
  } catch {
    length = null;
  }
  return {
    repr: r.repr(), len: length, annotations: Array.from(r.annotations, ([k, v]) => [k, v]),
    features: r.features.map((f) => [f.type, String(f.location), Array.from(f.qualifiers as Map<string, unknown>)]),
  };
}
const encHsp = (h: HSP): Json => ({
  num: h.num ?? null, score: { f: pyFloatRepr(h.score as number) }, annotations: Array.from(h.annotations, ([k, v]) => [k, num(k, v)]), coordinates: h.coordinates,
  target: encSeqRecord(h.target as SeqRecord), query: encSeqRecord(h.query as SeqRecord), repr: h.repr(), str: h.toString(),
});
function encHit(h: Hit): Json {
  const out: { [k: string]: Json } = { num: h.num ?? null, target: encSeqRecord(h.target), hsps: Array.from(h, (x) => encHsp(x as HSP)), repr: h.repr() };
  if (h.targets !== undefined) out.targets = h.targets.map(encSeqRecord);
  if (h.length > 0) out.str = h.toString();
  return out;
}
function encRun(x: { [k: string]: unknown }): Json {
  const out: { [k: string]: Json } = {};
  for (const key of ["program", "version", "reference", "db", "param", "mbstat"]) {
    if (x[key] !== undefined) out[key] = x[key] instanceof Map ? encDict(x[key] as Map<string, unknown>) : x[key];
  }
  return out;
}
const run = (x: unknown): Json => encRun(x as { [k: string]: unknown });
const encRecord = (r: BlastRecord): Json => ({
  num: r.num ?? null, query: encSeqRecord(r.query), stat: encDict(r.stat), message: r.message ?? null, hits: Array.from(r, encHit), repr: r.repr(), str: r.toString(), run: run(r),
});

/** An error as the generator records one, with the two Python spells for "that was not there" counted as one. */
function exc(e: unknown): Exc {
  const error = e as Error;
  return normal({ type: error.name, msg: error.message });
}
function normal(e: Exc): Exc {
  return e.type === "AttributeError" || e.type === "TypeError" ? { type: "AttributeError", msg: "" } : e;
}
const source = (c: Case, text: string) => (c.text ? text : latin1(text));

function runParse(c: Case): Json {
  const out: { [k: string]: Json } = {};
  const records: Json[] = [];
  try {
    const parsed = parse(source(c, textOf(c)), NAME);
    out.header = { ...(run(parsed) as object), query: encSeqRecord(parsed.query), repr: parsed.repr() };
    for (const record of parsed) {
      records.push(c.light ? { repr: record.repr(), hits: Array.from(record, (h) => h.repr()), hsps: Array.from(record, (h) => Array.from(h, (x) => (x as HSP).repr())) } : encRecord(record));
    }
    out.after = run(parsed);
  } catch (e) {
    out.exc = exc(e);
  }
  out.records = records;
  return out;
}

function runRead(c: Case): Json {
  try {
    return { record: encRecord(read(source(c, textOf(c)), NAME)) };
  } catch (e) {
    return { exc: exc(e) };
  }
}

function runUse(c: Case): Json {
  const steps: Json[] = [];
  try {
    const records = parse(latin1(textOf(c)), NAME);
    for (const step of c.script as string[]) {
      if (step === "next") {
        const next = records.next();
        steps.push(next.done ? "StopIteration" : next.value.repr());
      } else if (step === "len") steps.push(records.length);
      else if (step === "iterate") steps.push(Array.from(records, (r) => r.repr()));
      else if (step === "str") steps.push(records.toString());
      else if (step === "repr") steps.push(records.repr());
      else if (step === "slice") {
        const part = records.getSlice();
        steps.push(["Records", part.repr(), part.data.map((r) => r.repr()), run(part)]);
      } else if (step === "slice1") {
        const part = records.getSlice(1);
        steps.push(["Records", part.data.map((r) => r.repr()), run(part)]);
      } else if (step === "mbstat") steps.push(encDict(records.mbstat));
      else if (step === "close") { records.close(); steps.push(null); }
      else steps.push(records.get(Number(step)).repr());
    }
  } catch (e) {
    steps.push({ exc: exc(e) });
  }
  return { steps };
}

function runRecord(c: Case): Json {
  const record = parse(latin1(textOf(c)), NAME).get(0);
  const out: { [k: string]: Json } = { keys: record.ids() };
  out.probes = (c.probes as { key: string | number | null }[]).map(({ key }) => {
    const entry: { [k: string]: Json } = { key };
    try { entry.get = record.get(key as string).repr(); } catch (e) { entry.get_exc = exc(e); }
    entry.has = record.has(key);
    try { entry.index = record.index(key); } catch (e) { entry.index_exc = exc(e); }
    return entry;
  });
  out.slices = (c.slices as [[number | null, number | null], Json][]).map(([bounds]) => [bounds, encRecord(record.getSlice(bounds[0], bounds[1]))]);
  if (record.length > 0) {
    const hit = record.get(0);
    const wanted = c.hit as { gets: [number, Json][]; slices: [[number | null, number | null], ...Json[]][] };
    out.hit = {
      gets: wanted.gets.map(([index]) => { try { return [index, hit.get(index).repr()]; } catch (e) { return [index, { exc: exc(e) }]; } }),
      slices: wanted.slices.map(([bounds]) => { const part = hit.getSlice(bounds[0], bounds[1]); return [bounds, "Hit", part.repr(), Array.from(part, (x) => (x as HSP).repr())]; }),
    };
  }
  return out;
}

function runWrite(c: Case): Json {
  const out: { [k: string]: Json } = {};
  const stream = new ByteWriter();
  // A text-mode file in Python is, here, a target that does not say it takes bytes.
  const target = c.text ? { write: (data: Uint8Array) => stream.write(data) } : stream;
  try {
    out.count = write(parse(latin1(textOf(c)), NAME), target, c.fmt as string);
  } catch (e) {
    out.exc = exc(e);
  }
  if (!c.text) out.written = fromLatin1(stream.toBytes());
  return out;
}

const RUNNERS: { [fn: string]: (c: Case) => Json } = { parse: runParse, read: runRead, use: runUse, record: runRecord, write: runWrite };

/** Where two values first differ, as a path and the two things found there. */
function firstDiff(got: Json, want: Json, path = ""): string | null {
  if (JSON.stringify(got) === JSON.stringify(want)) return null;
  if (got !== null && want !== null && typeof got === "object" && typeof want === "object") {
    const keys = new Set([...Object.keys(got as object), ...Object.keys(want as object)]);
    for (const k of keys) {
      const d = firstDiff((got as { [k: string]: Json })[k], (want as { [k: string]: Json })[k], `${path}.${k}`);
      if (d !== null) return d;
    }
  }
  return `${path}: got ${JSON.stringify(got)?.slice(0, 300)} want ${JSON.stringify(want)?.slice(0, 300)}`;
}

/** What the generator recorded for a case, in the shape the runners return. */
function wanted(c: Case): Json {
  const { kind: _kind, fn, xml: _xml, light: _light, text: _text, script: _script, fmt: _fmt, ...rest } = c;
  const out = rest as { [k: string]: Json };
  if (out.exc !== undefined) out.exc = normal(out.exc as Exc);
  if (typeof out.written === "number") out.written = golden.texts[out.written]!;
  if (fn === "use") out.steps = (out.steps as Json[]).map((s) => (s !== null && typeof s === "object" && "exc" in s ? { exc: normal((s as { exc: Exc }).exc) } : s));
  if (fn === "record") {
    out.probes = (out.probes as { [k: string]: Json }[]).map((p) => ({ ...p, ...(p.get_exc ? { get_exc: normal(p.get_exc as Exc) } : {}), ...(p.index_exc ? { index_exc: normal(p.index_exc as Exc) } : {}) }));
    if (out.hit) (out.hit as { gets: [number, Json][] }).gets = (out.hit as { gets: [number, Json][] }).gets.map(([i, v]) => [i, v !== null && typeof v === "object" ? { exc: normal((v as { exc: Exc }).exc) } : v]);
  }
  return out;
}

describe("Bio.Blast results: parity with Biopython", () => {
  const groups = [...new Set(golden.cases.map((c) => `${c.fn}: ${c.kind}`))];
  for (const group of groups) {
    const cases = golden.cases.map((c, index) => ({ c, index })).filter(({ c }) => `${c.fn}: ${c.kind}` === group);
    it(`${group} (${cases.length} cases)`, () => {
      const failures: string[] = [];
      for (const { c, index } of cases) {
        const d = firstDiff(RUNNERS[c.fn]!(c), wanted(c));
        if (d !== null) failures.push(`#${index} ${d}`);
      }
      expect(failures.slice(0, Number(process.env.SHOW ?? 3)), `${failures.length} of ${cases.length} differ`).toEqual([]);
    });
  }

  it(`html.unescape, html.escape and the reference's encoding (${golden.html.length} texts)`, () => {
    for (const h of golden.html) {
      expect(htmlUnescape(h.text), h.text).toBe(h.unescape);
      expect(htmlEscape(h.text), h.text).toBe(h.escape);
      let reference: string | { exc: Exc };
      try {
        reference = encodeReference(h.text);
      } catch (e) {
        reference = { exc: exc(e) };
      }
      expect(reference, h.text).toEqual(typeof h.reference === "string" ? h.reference : { exc: normal(h.reference.exc) });
    }
  });

  it("holds a list of records as they are", () => {
    const records = new Records([]);
    expect(records.length).toBe(0);
    expect(Array.from(records)).toEqual([]);
  });
});
