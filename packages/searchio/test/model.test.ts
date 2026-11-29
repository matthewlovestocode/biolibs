/**
 * Replays the Bio.SearchIO model golden cases (reference/golden/gen_searchio_model_cases.py).
 *
 * A case is a short program — make these fragments, HSPs, hits and query results, then do these things to them —
 * and what Biopython answered after every step: a value, or an exception with its message, and any warning. The
 * same program is run here, step for step.
 */
import { readFileSync } from "node:fs";
import { MultipleSeqAlignment } from "@biolibs/align";
import { KeyError, captureWarnings, pyFloatRepr } from "@biolibs/core";
import { HSP, HSPFragment, Hit, QueryResult } from "@biolibs/searchio";
import { Seq } from "@biolibs/seq";
import { SeqFeature, SimpleLocation } from "@biolibs/seqfeature";
import { SeqRecord } from "@biolibs/seqrecord";
import { describe, expect, it } from "vitest";

type Json = unknown;
type Op = [string, string, ...Json[]];
interface Result { v?: Json; exc?: { type: string; msg: string }; skip?: boolean; hang?: boolean; warnings?: [string, string][] }
type Model = QueryResult | Hit | HSP | HSPFragment;
type Env = Map<string, Model>;
type Loose = { [name: string]: unknown };

const golden = JSON.parse(readFileSync(new URL("./golden/model.json", import.meta.url), "utf8")) as { programs: { kind: string; steps: Op[]; results: Result[] }[] };

/** Python's name for an attribute or method, as the port spells it. */
const camel = (name: string): string => name.replace(/([a-z0-9])_([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
const isModel = (x: unknown): x is Model => x instanceof QueryResult || x instanceof Hit || x instanceof HSP || x instanceof HSPFragment;
const len = (x: unknown): number => (x as { length: number }).length;

/** The functions a step may pass, by the names the generator gives them. */
const FUNCTIONS: { [name: string]: (x: Loose) => unknown } = {
  true: () => true,
  false: () => false,
  len_gt1: (x) => len(x) > 1,
  id: (x) => x.id,
  neg_len: (x) => -len(x),
  evalue: (x) => attribute(x, "evalue"),
  evalue_small: (x) => ((x.evalue as number | undefined) ?? 1) < 0.01,
  output_index: (x) => x.outputIndex,
  identity: (x) => x,
  first_fragment: (x) => (x as unknown as HSP).get({ stop: 1 }),
  aln_span: (x) => x.alnSpan,
  tuple_key: (x) => [len(x), x.id],
};

/** Python's `getattr`: a property that is not there is an error, not `undefined`. */
function attribute(obj: Loose, name: string): unknown {
  const value = obj[name];
  if (value === undefined && !(name in obj)) throw new TypeError(`no attribute '${name}'`);
  return value;
}

function valueOf(env: Env, v: Json): unknown {
  if (Array.isArray(v)) return v.map((x) => valueOf(env, x));
  if (v !== null && typeof v === "object") {
    const o = v as { ref?: string; slice?: (number | null)[]; fn?: string; rec?: string; tuple?: Json[]; feature?: [number, number]; dict?: [string, Json][] };
    if (o.ref !== undefined) {
      const found = env.get(o.ref);
      if (found === undefined) throw new KeyError(`'${o.ref}'`);
      return found;
    }
    if (o.slice !== undefined) return { start: o.slice[0], stop: o.slice[1], step: o.slice[2] };
    if (o.fn !== undefined) return FUNCTIONS[o.fn];
    if (o.rec !== undefined) return new SeqRecord(new Seq(o.rec), "given", "given name", "given description");
    if (o.tuple !== undefined) return o.tuple.map((x) => valueOf(env, x));
    if (o.feature !== undefined) return new SeqFeature(new SimpleLocation(o.feature[0], o.feature[1]), "misc");
    if (o.dict !== undefined) return new Map(o.dict.map(([k, x]) => [k, valueOf(env, x)]));
  }
  return v;
}

/** A value in the generator's encoding. `float` says the number is a Python float, which prints differently. */
function enc(x: unknown, float = false): Json {
  if (x === null || x === undefined || typeof x === "boolean" || typeof x === "string") return x ?? null;
  if (typeof x === "number") return float || !Number.isInteger(x) ? { f: pyFloatRepr(x) } : x;
  if (isModel(x)) return { o: x.constructor.name, repr: x.repr() };
  if (x instanceof SeqRecord) return { rec: x.repr(), features: x.features.map((f) => f.repr()), annotations: Array.from(x.annotations, ([k, v]) => [k, enc(v)]) };
  if (x instanceof Seq) return { seq: x.toString() };
  if (x instanceof SeqFeature) return { feature: x.repr() };
  if (x instanceof MultipleSeqAlignment) return { msa: Array.from(x, (r) => [r.id, r.seq!.toString()]), molecule_type: (x as unknown as { moleculeType?: string }).moleculeType ?? null };
  if (x instanceof Map) return { d: Array.from(x, ([k, v]) => [k, enc(v)]) };
  if (Array.isArray(x)) return x.map((i) => enc(i));
  if (typeof (x as Iterable<unknown>)[Symbol.iterator] === "function") return Array.from(x as Iterable<unknown>, (i) => enc(i));
  throw new Error(`cannot encode ${String(x)}`);
}

const SKIPPABLE = ["f1", "f2", "f3", "h1", "h2", "h3", "t1", "t2", "t3", "q1", "q2"];
class Skip extends Error {}

function step(env: Env, op: Op): Json {
  const [kind, name] = op;
  const made = (names: string[]): Model[] => names.map((n) => {
    const found = env.get(n);
    if (found === undefined) {
      if (SKIPPABLE.includes(n)) throw new Skip();
      throw new KeyError(`'${n}'`);
    }
    return found;
  });
  if (kind === "frag") {
    const k = op[2] as { [key: string]: Json };
    const arg = (key: string, fallback: unknown): unknown => (key in k ? valueOf(env, k[key]) : fallback);
    env.set(name, new HSPFragment(arg("hit_id", "<unknown id>") as string, arg("query_id", "<unknown id>") as string, arg("hit", null) as string, arg("query", null) as string, arg("molecule_type", null) as string));
    return null;
  }
  if (kind === "hsp") { env.set(name, new HSP(made(op[2] as string[]) as HSPFragment[], ...(op.slice(3) as [number?]))); return null; }
  if (kind === "hit") { env.set(name, new Hit(made(op[2] as string[]) as HSP[], ...(op.slice(3) as [string?, string?]))); return null; }
  if (kind === "qr") { env.set(name, new QueryResult(made(op[2] as string[]) as Hit[], ...(op.slice(3) as [string?]))); return null; }
  const obj = env.get(name) as unknown as Loose;
  const keep = (result: unknown, as: Json): unknown => {
    // Never an object of one class under the name of another's, as in the generator.
    if (typeof as !== "string" || !isModel(result)) return result;
    const namedFor = /^[fhtq][0-9]+$/.test(as) ? { f: HSPFragment, h: HSP, t: Hit, q: QueryResult }[as[0] as "f" | "h" | "t" | "q"] : null;
    if ((namedFor === null || namedFor === result.constructor) && (!env.has(as) || env.get(as)!.constructor === result.constructor)) env.set(as, result);
    return result;
  };
  switch (kind) {
    case "set": obj[camel(op[2] as string)] = valueOf(env, op[3]); return null;
    case "get": return enc(attribute(obj, camel(op[2] as string)), op[2] === "evalue" || op[2] === "bitscore");
    case "call": {
      const method = obj[camel(op[2] as string)];
      if (typeof method !== "function") throw new TypeError(`no method '${String(op[2])}'`);
      return enc(keep(method.apply(obj, (op[3] as Json[]).map((a) => valueOf(env, a))), op[4]));
    }
    case "item": return enc(keep((obj as unknown as { get(key: unknown): unknown }).get(valueOf(env, op[2])), op[3]));
    case "setitem": (obj as unknown as { set(key: unknown, value: unknown): void }).set(valueOf(env, op[2]), valueOf(env, op[3])); return null;
    case "delitem": (obj as unknown as { delete(key: unknown): void }).delete(valueOf(env, op[2])); return null;
    case "len": return len(obj);
    case "str": return String(obj);
    case "repr": return (obj as unknown as Model).repr();
    case "iter": return enc([...(obj as unknown as Iterable<unknown>)]);
    case "bool": return len(obj) > 0;
    case "in": return (obj as unknown as { has(key: unknown): boolean }).has(valueOf(env, op[2]));
    default: throw new Error(kind);
  }
}

/** Python has two spells for "that was not there", and words them differently between releases: only that one was cast is compared. */
const normal = (r: Result): Result => (r.exc !== undefined && (r.exc.type === "AttributeError" || r.exc.type === "TypeError") ? { ...r, exc: { type: "AttributeError", msg: "" } } : r);

function run(steps: Op[], wanted: Result[]): Result[] {
  const env: Env = new Map();
  return steps.map((op, i) => {
    if (wanted[i]!.hang) return { hang: true };
    const isMaker = ["frag", "hsp", "hit", "qr"].includes(op[0]);
    if (!isMaker && !env.has(op[1])) return { skip: true };
    const caught = captureWarnings(() => step(env, op));
    let out: Result;
    if (caught.error instanceof Skip) out = { skip: true };
    else if (caught.error !== undefined) out = normal({ exc: { type: (caught.error as Error).name, msg: (caught.error as Error).message } });
    else out = { v: caught.result ?? null };
    if (caught.warnings.length > 0) out.warnings = caught.warnings.map((w) => [w.category, w.message]);
    return out;
  });
}

describe("Bio.SearchIO model: parity with Biopython", () => {
  for (const kind of [...new Set(golden.programs.map((p) => p.kind))]) {
    const programs = golden.programs.map((p, index) => ({ p, index })).filter(({ p }) => p.kind === kind);
    const steps = programs.reduce((n, { p }) => n + p.steps.length, 0);
    it(`${kind} (${programs.length} programs, ${steps} steps)`, () => {
      const failures: string[] = [];
      for (const { p, index } of programs) {
        const got = run(p.steps, p.results);
        for (let i = 0; i < p.steps.length; i++) {
          const want = normal(p.results[i]!);
          if (JSON.stringify(got[i]) !== JSON.stringify(want)) {
            failures.push(`program ${index} step ${i} ${JSON.stringify(p.steps[i]).slice(0, 150)}\n      got  ${JSON.stringify(got[i]).slice(0, 400)}\n      want ${JSON.stringify(want).slice(0, 400)}`);
            break;
          }
        }
      }
      expect(failures.slice(0, Number(process.env.SHOW ?? 3)).join("\n"), `${failures.length} of ${programs.length} programs differ`).toBe("");
    });
  }
});
