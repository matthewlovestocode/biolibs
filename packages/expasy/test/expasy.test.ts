/**
 * Replays the Bio.ExPASy golden cases (reference/golden/gen_expasy_cases.py). For each of the four parsers,
 * every record `parse` gave before it finished or failed, and what `read` made of the same file, must be
 * what Biopython 1.88 gave.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cellosaurus, Enzyme, Prodoc, Prosite } from "../src/index.js";
import { apply, call, canon, collect, want, type Edit, type Exc } from "./replay.js";

interface Result { out?: unknown[]; v?: unknown; exc?: Exc }
interface Case { src: [string, ...Edit[]]; parse: Result; read: Result }
interface Golden { files: { [name: string]: string }; cases: Case[] }

/** Biopython's attribute names are snake_case; the port's are camelCase. */
const snake = (name: string): string => name.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());

/** An object's own fields under their Python names, leaving out any that are unset. */
function fields(o: object): { [k: string]: unknown } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [snake(k), v]));
}

/** A dictionary record: its items in order, and its two string forms. */
const encMap = (r: Enzyme.Record | cellosaurus.Record | null): unknown =>
  r === null ? null : { items: [...r.entries()].map(([k, v]) => [k, v.length === undefined ? v : Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? [...x] : x)) : v]), str: r.toString(), repr: r.repr() };

/** A Prodoc record with its references. */
const encProdoc = (r: Prodoc.Record | null): unknown =>
  r === null ? null : { ...fields(r), references: r.references.map(fields) };

/** A PROSITE record. */
const encProsite = (r: Prosite.Record | null): unknown => (r === null ? null : fields(r));

interface Parser<R> { parse(text: string): Iterable<R>; read(text: string): R | null }

const MODULES: [string, Parser<unknown>, (r: never) => unknown][] = [
  ["enzyme", Enzyme, encMap],
  ["cellosaurus", cellosaurus, encMap],
  ["prodoc", Prodoc, encProdoc],
  ["prosite", Prosite, encProsite],
];

describe("Bio.ExPASy golden cases", () => {
  for (const [name, mod, enc] of MODULES) {
    const golden = JSON.parse(readFileSync(new URL(`./golden/${name}.json`, import.meta.url), "utf8")) as Golden;
    it(`${name}: parse and read agree with Biopython on ${golden.cases.length} files`, () => {
      const bad: string[] = [];
      for (const c of golden.cases) {
        const text = apply(golden.files[c.src[0]]!, c.src.slice(1) as Edit[]);
        const got = { parse: collect(() => mod.parse(text), enc as (r: unknown) => unknown), read: call(() => mod.read(text), enc as (r: unknown) => unknown) };
        const wanted = { parse: want(c.parse), read: want(c.read) };
        if (canon(got) !== canon(wanted)) {
          const [g, w] = [canon(got), canon(wanted)];
          let i = 0;
          while (g[i] === w[i]) i += 1;
          bad.push(`${JSON.stringify(c.src)}\n  want …${w.slice(Math.max(0, i - 60), i + 160)}\n  got  …${g.slice(Math.max(0, i - 60), i + 160)}`);
        }
      }
      expect(bad.slice(0, 4)).toEqual([]);
      expect(bad.length).toBe(0);
    });
  }
});
